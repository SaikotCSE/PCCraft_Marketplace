from __future__ import annotations

from io import StringIO

from django.core.management import call_command

from apps.brands.models import Brand
from apps.categories.management.commands.seed_catalog import merge_legacy_categories
from apps.categories.models import Category
from apps.common.models import AuditLog
from apps.common.testing import API, ApiTestCase, png
from apps.compatibility.models import CompatibilityRule

ADMIN = f"{API}/admin/categories/"


class CategoryTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.client_for(self.make_admin())

    def test_admin_creates_edits_and_deletes(self):
        template = [{"key": "socket", "label": "Socket", "type": "str"}]
        made = self.ok(self.admin.post(ADMIN, {"name": "CPU", "spec_template": template}), 201)
        self.assertEqual(made["slug"], "cpu")
        shown = self.ok(self.anonymous.get(f"{API}/categories/cpu/"))
        self.assertEqual(shown["spec_template"], template)
        self.ok(self.admin.patch(f"{ADMIN}cpu/", {"description": "Processors"}))
        self.ok(self.admin.delete(f"{ADMIN}cpu/"))
        self.fails(self.anonymous.get(f"{API}/categories/cpu/"), 404)
        self.ok(self.admin.patch(f"{ADMIN}cpu/restore/"))
        self.ok(self.anonymous.get(f"{API}/categories/cpu/"))

    def test_spec_templates_are_checked(self):
        for template in (
            {"socket": {"type": "str"}},
            [{"label": "No key"}],
            [{"key": "tdp"}, {"key": "tdp"}],
            [{"key": "tdp", "type": "watts"}],
        ):
            body = {"name": "CPU", "spec_template": template}
            self.assertIn("spec_template", self.fails(self.admin.post(ADMIN, body), 400)["fields"])
        made = self.ok(self.admin.post(
            ADMIN, {"name": "CPU", "spec_template": [{"key": "tdp_w", "type": "integer"}]},
        ), 201)
        self.assertEqual(
            made["spec_template"], [{"key": "tdp_w", "label": "Tdp w", "type": "int"}],
        )

    def test_new_spec_fields_are_added_without_touching_the_others(self):
        mine = [{"key": "socket", "label": "My socket", "type": "str"}]
        cpu = self.make_category("cpu", spec_template=mine)
        for _ in range(2):
            call_command("backfill_category_templates", stdout=StringIO())
            cpu.refresh_from_db()
            keys = [field["key"] for field in cpu.spec_template]
            self.assertEqual(cpu.spec_template[:1], mine)
            self.assertIn("cooler_included", keys)
            self.assertEqual(len(keys), len(set(keys)))

    def test_the_admin_list_searches_and_an_icon_can_be_removed(self):
        self.make_category("cpu-cooler")
        self.make_category("gpu")
        found = self.ok(self.admin.get(f"{ADMIN}?search=u-cool"))
        self.assertEqual([row["slug"] for row in found], ["cpu-cooler"])
        change = {"icon": png(), "spec_template": '[{"key": "height_mm", "type": "int"}]'}
        shown = self.ok(self.admin.patch(f"{ADMIN}cpu-cooler/", change, format="multipart"))
        self.assertTrue(shown["icon"])
        self.assertEqual(shown["spec_template"][0]["key"], "height_mm")
        shown = self.ok(self.admin.patch(f"{ADMIN}cpu-cooler/", {"icon": ""}, format="multipart"))
        self.assertIsNone(shown["icon"])

    def test_only_admins_write(self):
        for client in (self.client_for(self.make_user()), self.client_for(self.make_vendor().user)):
            self.fails(client.post(ADMIN, {"name": "CPU"}), 403)

    def test_the_public_address_takes_writes_from_admins_too(self):
        url = f"{API}/categories/"
        self.fails(self.anonymous.post(url, {"name": "CPU"}), 401)
        self.fails(self.client_for(self.make_user()).delete(f"{url}cpu/"), 403)
        self.ok(self.admin.post(url, {"name": "CPU"}), 201)
        self.ok(self.admin.patch(f"{url}cpu/", {"description": "Processors"}))
        self.ok(self.admin.delete(f"{url}cpu/"))
        self.fails(self.anonymous.get(f"{url}cpu/"), 404)
        self.assertEqual(
            set(AuditLog.objects.values_list("action", flat=True)),
            {"category.create", "category.update", "category.soft_delete"},
        )

    def test_the_tree_counts_products_and_hides_what_is_off_sale(self):
        parent = self.make_category("storage", display_order=1)
        self.make_product(vendor=self.make_vendor(), category="storage")
        self.make_category("ssd", parent=parent)
        self.make_product(category="ssd")
        self.make_category("old", parent=parent, is_active=False)
        [tree] = self.ok(self.anonymous.get(f"{API}/categories/"))
        self.assertEqual((tree["slug"], tree["product_count"]), ("storage", 2))
        self.assertEqual([child["slug"] for child in tree["children"]], ["ssd"])
        flat = self.ok(self.anonymous.get(f"{API}/categories/?flat=1"))
        self.assertEqual({row["slug"]: row["product_count"] for row in flat}, {"storage": 1, "ssd": 1})

    def test_a_category_cannot_be_its_own_ancestor(self):
        parent = self.make_category("storage")
        child = self.make_category("ssd", parent=parent)
        for new_parent in (parent, child):
            self.fails(self.admin.patch(
                f"{ADMIN}storage/", {"parent": str(new_parent.pk)},
            ), 400)

    def test_categories_nest_one_level_deep(self):
        parent = self.make_category("storage")
        self.make_category("ssd", parent=parent)
        top = self.make_category("parts")
        self.fails(self.admin.patch(f"{ADMIN}storage/", {"parent": str(top.pk)}), 400)

    def test_two_categories_cannot_share_a_slug(self):
        self.make_category("cpu")
        response = self.admin.post(ADMIN, {"name": "Processors", "slug": "cpu"})
        self.assertIn(response.status_code, (400, 409))
        self.assertEqual(self.ok(self.admin.post(ADMIN, {"name": "CPU"}), 201)["slug"], "cpu-2")

    def test_a_category_with_products_cannot_be_erased(self):
        self.make_product(category="gpu")
        response = self.admin.delete(f"{ADMIN}gpu/hard/")
        self.assertIn(response.status_code, (400, 409))
        self.assertTrue(Category.objects.filter(slug="gpu").exists())

    def test_seeding_again_keeps_what_an_admin_changed(self):
        quiet = {"stdout": StringIO()}
        call_command("seed_catalog", **quiet)
        counts = [m.all_objects.count() for m in (Category, Brand, CompatibilityRule)]
        self.assertTrue(all(counts))
        Category.objects.filter(slug="cpu").update(name="Processors", spec_template=[])
        Brand.objects.filter(slug="amd").update(name="Advanced Micro Devices")
        Category.objects.filter(slug="ups").update(is_active=False)
        call_command("seed_catalog", **quiet)
        self.assertEqual(
            [m.all_objects.count() for m in (Category, Brand, CompatibilityRule)], counts,
        )
        cpu = Category.objects.get(slug="cpu")
        self.assertEqual((cpu.name, cpu.spec_template), ("Processors", []))
        self.assertFalse(Category.objects.filter(slug="ups").exists())

    def test_the_main_parts_come_first_unless_an_admin_decided(self):
        def first(count):
            return [row["slug"] for row in self.rows(self.anonymous.get(f"{API}/categories/"))][:count]

        call_command("seed_catalog", stdout=StringIO())
        self.assertEqual(first(3), ["cpu", "gpu", "motherboard"])
        # Shops from before this order existed get it once.
        Category.objects.update(display_order=0)
        self.assertEqual(first(1), ["accessories"])
        call_command("backfill_category_templates", stdout=StringIO())
        self.assertEqual(first(3), ["cpu", "gpu", "motherboard"])
        self.ok(self.admin.patch(f"{ADMIN}cpu/", {"display_order": 50}))
        call_command("backfill_category_templates", stdout=StringIO())
        self.assertEqual(first(2), ["gpu", "motherboard"])

    def test_old_plural_categories_are_merged(self):
        self.make_category("gpu")
        product = self.make_product(category="gpus")
        merge_legacy_categories()
        product.refresh_from_db()
        self.assertEqual(product.category.slug, "gpu")
        self.assertFalse(Category.objects.filter(slug="gpus").exists())
