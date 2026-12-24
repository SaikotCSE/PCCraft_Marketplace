from __future__ import annotations

from datetime import timedelta
from importlib import import_module
from unittest.mock import patch

from django.apps import apps as django_apps
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.accounts.models import VendorStatus
from apps.common.models import AuditLog
from apps.common.testing import API, ApiTestCase, png
from apps.products.models import Product, ProductImage, ProductStatus, StockAlert
from apps.products.tasks import send_stock_alerts

PRODUCTS = f"{API}/products/"
MINE = f"{API}/vendor/products/"


class PublicCatalogueTests(ApiTestCase):
    def slugs(self, query="", url=PRODUCTS):
        return [row["slug"] for row in self.rows(self.anonymous.get(f"{url}{query}"))]

    def test_only_products_on_sale_are_listed(self):
        shown = self.make_product()
        hidden = [
            self.make_product(status=ProductStatus.DRAFT),
            self.make_product(status=ProductStatus.HIDDEN),
            self.make_product(vendor=self.make_vendor(status=VendorStatus.REJECTED)),
        ]
        self.assertEqual(self.slugs(), [shown.slug])
        self.ok(self.anonymous.get(f"{PRODUCTS}{shown.slug}/"))
        for product in hidden:
            self.fails(self.anonymous.get(f"{PRODUCTS}{product.slug}/"), 404)

    def test_price_filter_uses_the_discount_only_while_it_runs(self):
        now = timezone.now()
        running = self.make_product(
            price=1000, discounted_price=500,
            discount_start=now - timedelta(days=1), discount_end=now + timedelta(days=1),
        )
        over = self.make_product(
            price=1000, discounted_price=500,
            discount_start=now - timedelta(days=2), discount_end=now - timedelta(days=1),
        )
        self.assertEqual(self.slugs("?max_price=600"), [running.slug])
        self.assertEqual(self.slugs("?on_sale=true"), [running.slug])
        self.assertEqual(self.slugs("?ordering=price"), [running.slug, over.slug])

    def test_a_parent_category_includes_its_children(self):
        parent = self.make_category("storage")
        self.make_category("ssd", parent=parent)
        drive = self.make_product(category="ssd")
        self.make_product(category="gpu")
        self.assertEqual(self.slugs("?category=storage"), [drive.slug])

    def test_search(self):
        card = self.make_product(name="GeForce RTX3060Ti Dual")
        self.make_product(name="Mechanical Keyboard", category="keyboard")
        for term in ("geforce", "3060"):
            self.assertEqual(self.slugs(f"?q={term}", f"{API}/search/"), [card.slug])
        self.assertEqual(self.slugs("?q=nothing-like-it", f"{API}/search/"), [])

    def test_compare_takes_two_to_four_products(self):
        slugs = [self.make_product().slug for _ in range(5)]
        for wrong in (slugs[:1], [slugs[0], slugs[0]], slugs):
            self.fails(self.anonymous.get(f"{PRODUCTS}compare/?ids={','.join(wrong)}"), 400)
        self.ok(self.anonymous.get(f"{PRODUCTS}compare/?ids={slugs[1]},{slugs[0]}"))
        error = self.fails(self.anonymous.get(f"{PRODUCTS}compare/?ids={slugs[0]},nope"), 404)
        self.assertEqual(error["fields"], {"missing_slugs": ["nope"]})


class SpecFilterTests(ApiTestCase):
    """Filters made from the category's spec fields."""

    def setUp(self):
        super().setUp()
        self.vendor = self.make_vendor()
        self.make_category("motherboard", spec_template=[
            {"key": "socket", "label": "Socket", "type": "str", "filter": True},
            {"key": "ram_type", "label": "RAM", "type": "list[str]", "filter": True},
            {"key": "ram_slots", "label": "RAM Slots", "type": "int", "filter": True},
            {"key": "wifi", "label": "Wi-Fi", "type": "bool", "filter": True},
            {"key": "width_mm", "label": "Width", "type": "int", "filter": True},
            {"key": "chipset", "label": "Chipset", "type": "str"},
        ])
        self.a = self.board("AM5", ["DDR5"], 4, True, 244, price=300)
        self.b = self.board("AM5", ["DDR5"], 2, False, 170, price=200)
        self.c = self.board("LGA1700", ["DDR4", "DDR5"], 4, True, 305, price=100)
        self.make_product(self.vendor, "gpu", specs={"socket": "AM5"})

    def board(self, socket, ram_type, ram_slots, wifi, width_mm, **fields):
        return self.make_product(self.vendor, "motherboard", specs={
            "socket": socket, "ram_type": ram_type, "ram_slots": ram_slots,
            "wifi": wifi, "width_mm": width_mm, "chipset": "X",
        }, **fields)

    def found(self, query) -> set:
        url = f"{PRODUCTS}?category=motherboard&{query}"
        return {row["slug"] for row in self.rows(self.anonymous.get(url))}

    def facets(self, query="") -> dict:
        data = self.ok(self.anonymous.get(f"{PRODUCTS}facets/?category=motherboard&{query}"))
        return {**data, "specs": {facet["key"]: facet for facet in data["specs"]}}

    @staticmethod
    def counts(facet) -> dict:
        return {option["value"]: option["count"] for option in facet["options"]}

    def test_each_type_of_spec_can_be_filtered(self):
        a, b, c = self.a.slug, self.b.slug, self.c.slug
        for query, expected in {
            "spec__socket=AM5": {a, b},
            "spec__socket=AM5&spec__socket=LGA1700": {a, b, c},
            "spec__socket=AM5&spec__ram_slots=4": {a},
            "spec__ram_type=DDR4": {c},
            "spec__ram_type=DDR": set(),
            "spec__wifi=true": {a, c},
            "spec__wifi=false": {b},
            "spec__width_mm__gte=200&spec__width_mm__lte=300": {a},
            "spec__width_mm__lte=244": {a, b},
            # Not marked as a filter, or not a spec at all: ignored.
            "spec__chipset=nope&spec__colour=red": {a, b, c},
        }.items():
            with self.subTest(query):
                self.assertEqual(self.found(query), expected)

    def test_a_wrong_value_is_explained(self):
        for query in (
            "spec__ram_slots=many", "spec__width_mm__gte=x", "spec__wifi=maybe",
            "spec__ram_slots=nan", "spec__width_mm__lte=inf", "spec__width_mm__lte=1e999",
        ):
            for url in (PRODUCTS, f"{PRODUCTS}facets/"):
                error = self.fails(self.anonymous.get(f"{url}?category=motherboard&{query}"), 400)
                self.assertEqual(list(error["fields"]), [query.split("=")[0]])

    def test_a_single_value_counts_as_a_list(self):
        old = self.board("AM4", "DDR4", 4, True, 244)
        self.assertEqual(self.found("spec__ram_type=DDR4"), {self.c.slug, old.slug})

    def test_text_in_a_number_field_is_in_no_range(self):
        self.board("AM5", ["DDR5"], 4, True, "wide")
        self.board("AM5", ["DDR5"], 4, True, None)
        self.assertEqual(self.found("spec__width_mm__lte=200"), {self.b.slug})
        self.ok(self.anonymous.get(f"{PRODUCTS}facets/?category=motherboard&spec__width_mm__lte=200"))

    def test_facets_count_what_each_choice_would_find(self):
        facets = self.facets()
        self.assertEqual(self.counts(facets["specs"]["socket"]), {"AM5": 2, "LGA1700": 1})
        self.assertEqual(self.counts(facets["specs"]["ram_type"]), {"DDR4": 1, "DDR5": 3})
        self.assertEqual(facets["brands"], [{"slug": "acme", "name": "Acme", "count": 3}])
        self.assertEqual({k: float(v) for k, v in facets["price"].items()}, {"min": 100, "max": 300})
        self.assertNotIn("chipset", facets["specs"])

    def test_a_choice_narrows_the_other_facets_but_not_itself(self):
        facets = self.facets("spec__socket=AM5")["specs"]
        self.assertEqual(self.counts(facets["socket"]), {"AM5": 2, "LGA1700": 1})
        self.assertEqual(self.counts(facets["ram_slots"]), {2: 1, 4: 1})
        # Only one kind of memory is left, so there is nothing to choose.
        self.assertNotIn("ram_type", facets)

    def test_a_chosen_value_stays_visible_without_results(self):
        facets = self.facets("spec__socket=LGA1700&spec__ram_slots=2")["specs"]
        self.assertEqual(self.counts(facets["ram_slots"]), {2: 0, 4: 1})

    def test_many_numbers_become_a_range(self):
        for width in range(100, 111):
            self.board("AM5", ["DDR5"], 4, True, width)
        facet = self.facets()["specs"]["width_mm"]
        self.assertEqual((facet["kind"], facet["min"], facet["max"]), ("range", 100, 305))

    def test_other_categories_have_no_spec_facets(self):
        for query in ("", "?category=gpu", "?category=motherboard,gpu", "?category=nope"):
            data = self.ok(self.anonymous.get(f"{PRODUCTS}facets/{query}"))
            self.assertEqual(data["specs"], [])

    def test_cards_show_the_specs_people_filter_by(self):
        card = next(
            row for row in self.rows(self.anonymous.get(f"{PRODUCTS}?category=motherboard"))
            if row["slug"] == self.a.slug
        )
        self.assertEqual(card["highlights"], [
            {"label": "Socket", "value": "AM5"}, {"label": "RAM", "value": ["DDR5"]},
            {"label": "RAM Slots", "value": 4}, {"label": "Wi-Fi", "value": True},
        ])

    def test_a_category_counts_its_children(self):
        self.make_category("itx-board", parent=self.a.category)
        self.make_product(self.vendor, "itx-board")
        counts = {row["slug"]: row["count"] for row in self.facets()["categories"]}
        self.assertEqual(counts, {"motherboard": 4, "itx-board": 1, "gpu": 1})

    def test_filter_by_rating(self):
        Product.objects.filter(pk=self.a.pk).update(average_rating=4.5)
        self.assertEqual(self.found("min_rating=4"), {self.a.slug})


class VendorProductTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.store = self.make_vendor()
        self.vendor = self.client_for(self.store.user)
        self.other = self.client_for(self.make_vendor().user)
        self.body = {
            "name": "Fast Card", "brand": self.make_product().brand.slug, "category": "gpu",
            "description": "A fast card.", "base_price": "1000.00", "sku": "FC-1",
            "stock_quantity": 5, "status": "ACTIVE",
        }

    def create(self, **extra):
        return self.vendor.post(MINE, {**self.body, **extra}, format="multipart")

    def test_create_and_edit(self):
        made = self.ok(self.create(images=[png(), png()]), 201)
        self.assertEqual(len(made["images"]), 2)
        url = f"{MINE}{made['slug']}/"
        self.ok(self.vendor.patch(url, {"stock_quantity": 9}))
        self.assertEqual(Product.objects.get(slug=made["slug"]).stock_quantity, 9)
        self.fails(self.other.patch(url, {"stock_quantity": 0}), 404)
        self.fails(self.create(), 409, "duplicate_sku")

    def test_bad_input_is_refused(self):
        fake = SimpleUploadedFile("a.png", b"<script>alert(1)</script>", "image/png")
        for bad in (
            {"discounted_price": "1000.00"}, {"base_price": "-1"}, {"category": "nope"},
            {"status": "HIDDEN"}, {"images": [fake]},
        ):
            with self.subTest(list(bad)[0]):
                self.fails(self.create(**bad), 400)
        self.assertFalse(Product.all_objects.filter(sku="FC-1").exists())

    def test_vendors_cannot_feature_their_own_products(self):
        self.ok(self.create(is_featured="true"), 201)
        self.assertFalse(Product.objects.get(sku="FC-1").is_featured)

    def test_pictures(self):
        url = f"{MINE}{self.ok(self.create(images=[png()]), 201)['slug']}/images/"
        first = ProductImage.objects.get()
        second = self.ok(self.vendor.post(url, {"images": [png()]}, format="multipart"), 201)[0]
        self.ok(self.vendor.patch(f"{url}{second['id']}/set-primary/"))
        self.assertEqual(str(ProductImage.objects.get(is_primary=True).pk), second["id"])
        self.ok(self.vendor.delete(f"{url}{second['id']}/"))
        first.refresh_from_db()
        self.assertTrue(first.is_primary)
        self.fails(self.other.delete(f"{url}{first.pk}/"), 404)

    def test_a_moderated_product_stays_hidden(self):
        slug = self.ok(self.create(), 201)["slug"]
        admin = self.client_for(self.make_admin())
        self.fails(self.vendor.patch(f"{API}/admin/products/{slug}/hide/"), 403)
        self.ok(admin.patch(f"{API}/admin/products/{slug}/hide/", {"reason": "Counterfeit"}))
        self.fails(self.vendor.patch(f"{MINE}{slug}/", {"status": "ACTIVE"}), 403)
        self.fails(self.anonymous.get(f"{PRODUCTS}{slug}/"), 404)
        self.ok(admin.patch(f"{API}/admin/products/{slug}/restore/"))
        self.ok(self.anonymous.get(f"{PRODUCTS}{slug}/"))
        self.assertEqual(AuditLog.objects.filter(target_id=str(
            Product.objects.get(slug=slug).pk)).count(), 2)

    def test_admins_remove_products_for_good_and_orders_keep_their_copy(self):
        admin = self.client_for(self.make_admin())
        unused, ordered = self.make_product(self.store), self.make_product(self.store)
        item = self.make_delivered_item(self.make_user(), ordered)
        url = f"{API}/admin/products/"
        self.fails(self.vendor.delete(f"{url}{unused.slug}/"), 403)
        self.ok(admin.patch(f"{url}{unused.pk}/moderate/", {"status": "HIDDEN"}))
        self.fails(admin.patch(f"{url}{unused.pk}/moderate/", {"status": "LOST"}), 400)
        self.assertEqual(self.ok(admin.get(f"{url}{unused.pk}/"))["status"], "HIDDEN")
        self.ok(admin.delete(f"{url}{ordered.pk}/"))
        for product in (unused, ordered):
            self.ok(admin.delete(f"{url}{product.slug}/"))
        self.assertFalse(Product.all_objects.filter(pk__in=[unused.pk, ordered.pk]).exists())
        item.refresh_from_db()
        self.assertEqual((item.product, item.product_name_snapshot), (None, ordered.name))
        self.fails(admin.delete(f"{url}nope/"), 404)

    def test_deleting_keeps_the_order_history(self):
        product = self.make_product(self.store)
        item = self.make_delivered_item(self.make_user(), product)
        self.ok(self.vendor.delete(f"{MINE}{product.slug}/"))
        self.fails(self.anonymous.get(f"{PRODUCTS}{product.slug}/"), 404)
        item.refresh_from_db()
        self.assertEqual(item.product_name_snapshot, product.name)

    def test_an_admin_finds_and_restores_archived_products(self):
        product = self.make_product(self.store)
        self.ok(self.vendor.delete(f"{MINE}{product.slug}/"))
        admin = self.client_for(self.make_admin())

        def statuses_listing_it():
            return [
                status for status in ("ARCHIVED", "ACTIVE")
                if product.slug in [row["slug"] for row in self.rows(
                    admin.get(f"{API}/admin/products/?status={status}"),
                )]
            ]

        self.assertEqual(statuses_listing_it(), ["ARCHIVED"])
        self.ok(admin.patch(f"{API}/admin/products/{product.slug}/restore/"))
        self.assertEqual(statuses_listing_it(), ["ACTIVE"])
        self.ok(self.anonymous.get(f"{PRODUCTS}{product.slug}/"))


class SpecTypeTests(ApiTestCase):
    """Specs are stored in the types the category declares."""

    TEMPLATE = [
        {"key": "cores", "label": "Cores", "type": "int"},
        {"key": "clock", "label": "Clock", "type": "float"},
        {"key": "igpu", "label": "Graphics", "type": "bool"},
        {"key": "memory", "label": "Memory", "type": "list[str]"},
        {"key": "bays", "label": "Bays", "type": "dict"},
        {"key": "latency", "label": "Latency", "type": "str"},
    ]

    def setUp(self):
        super().setUp()
        self.vendor = self.make_vendor()
        self.make_category("cpu", spec_template=self.TEMPLATE)
        self.product = self.make_product(self.vendor, "cpu")
        self.client = self.client_for(self.vendor.user)

    def save(self, specs):
        return self.client.patch(f"{MINE}{self.product.slug}/", {"specs": specs}, format="json")

    def test_values_are_converted(self):
        saved = self.ok(self.save({
            "cores": "8", "clock": "4.70", "igpu": "Yes", "memory": "DDR4, DDR5",
            "bays": {"3.5 inch": 2}, "latency": 30,
        }))["specs"]
        self.assertEqual(saved, {
            "cores": 8, "clock": 4.7, "igpu": True, "memory": ["DDR4", "DDR5"],
            "bays": {"3.5 inch": 2}, "latency": "30",
        })

    def test_new_products_are_converted_too(self):
        body = {
            "name": "Chip", "brand": self.product.brand.slug, "category": "cpu", "sku": "C-1",
            "base_price": "100.00", "specs": {"cores": "6"},
        }
        made = self.ok(self.client.post(MINE, body, format="json"), 201)
        self.assertEqual(made["specs"], {"cores": 6})

    def test_empty_values_are_dropped(self):
        self.assertEqual(self.ok(self.save({"cores": None, "latency": "", "memory": []}))["specs"], {})

    def test_what_cannot_be_converted_is_refused_by_name(self):
        for key, value in {
            "cores": 8.5, "clock": "fast", "igpu": "perhaps", "bays": "two", "latency": [1],
        }.items():
            with self.subTest(key):
                error = self.fails(self.save({key: value}), 400, "invalid_specs")
                label = next(e["label"] for e in self.TEMPLATE if e["key"] == key)
                self.assertTrue(error["message"].startswith(f"{label}: "), error)
                self.assertEqual(list(error["fields"]), [f"specs.{key}"])
        self.fails(self.save({"cores": True}), 400, "invalid_specs")
        self.fails(self.save({"wings": 2}), 400, "invalid_specs")


class StockAlertTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.user = self.make_user()
        self.buyer = self.client_for(self.user)
        self.product = self.make_product(stock_quantity=0)
        self.url = f"{PRODUCTS}{self.product.slug}/stock-alert/"

    def subscribed(self, method="get"):
        return self.ok(getattr(self.buyer, method)(self.url))["subscribed"]

    def restock(self):
        Product.objects.filter(pk=self.product.pk).update(stock_quantity=3)

    def test_asking_and_changing_your_mind(self):
        self.assertFalse(self.subscribed())
        self.assertTrue(self.subscribed("post"))
        self.assertTrue(self.subscribed("post"))
        self.assertEqual(StockAlert.objects.count(), 1)
        self.assertTrue(self.subscribed())
        self.assertFalse(self.subscribed("delete"))

    def test_only_customers_and_only_while_sold_out(self):
        self.fails(self.anonymous.post(self.url), 401)
        self.fails(self.client_for(self.product.vendor.user).post(self.url), 403)
        self.restock()
        self.fails(self.buyer.post(self.url), 400)
        self.assertFalse(StockAlert.objects.exists())

    def test_one_email_when_it_is_back(self):
        self.subscribed("post")
        self.assertEqual(send_stock_alerts(), 0)
        self.restock()
        self.assertEqual(send_stock_alerts(), 1)
        self.assertEqual(send_stock_alerts(), 0)
        self.assertEqual([m.to for m in mail.outbox], [[self.user.email]])
        self.assertIn(f"/products/{self.product.slug}", mail.outbox[0].body)

    def test_nothing_is_sent_for_a_hidden_product_or_a_closed_account(self):
        self.subscribed("post")
        self.restock()
        Product.objects.update(status=ProductStatus.HIDDEN)
        self.assertEqual(send_stock_alerts(), 0)
        Product.objects.update(status=ProductStatus.ACTIVE)
        self.user.is_active = False
        self.user.save()
        self.assertEqual(send_stock_alerts(), 0)

    def test_an_alert_survives_a_mail_server_that_is_down(self):
        self.subscribed("post")
        self.restock()
        with (
            patch("apps.products.tasks.send_email", side_effect=ConnectionRefusedError),
            self.assertLogs("apps.products.tasks", "ERROR"),
        ):
            self.assertEqual(send_stock_alerts(), 0)
        self.assertEqual(send_stock_alerts(), 1)


class ConvertSpecsMigrationTests(ApiTestCase):
    """Specs from before the types were checked, however odd they are."""

    def converted(self, specs, kind="int"):
        template = [{"key": "x", "type": kind}, "junk", {"label": "no key"}]
        product = self.make_product(category=f"c-{kind.replace('[', '-').strip(']')}", specs=specs)
        product.category.spec_template = template
        product.category.save()
        import_module("apps.products.migrations.0005_convert_specs").forwards(django_apps, None)
        product.refresh_from_db()
        return product.specs

    def test_values_that_mean_something_are_converted(self):
        for kind, old, new in (
            ("int", "65", 65), ("int", " 65.0 ", 65), ("float", "3.8", 3.8),
            ("bool", "Yes", True), ("bool", "none", False), ("bool", "Intel UHD 770", True),
            ("list[str]", "DDR4, DDR5", ["DDR4", "DDR5"]), ("str", 5, "5"),
        ):
            with self.subTest(kind=kind, old=old):
                self.assertEqual(self.converted({"x": old, "own": 1}, kind), {"x": new, "own": 1})

    def test_everything_else_stays_as_it_is(self):
        for specs in ({"x": "65 W"}, {"x": "nan"}, {"x": "inf"}, {"x": None}, {"x": [1]}, {}, ["x"]):
            with self.subTest(specs):
                self.assertEqual(self.converted(specs), specs)
