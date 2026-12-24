from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from apps.common.testing import API, ApiTestCase
from apps.compatibility.rules import seed_standard_rules
from apps.products.models import Product, ProductStatus
from apps.recommendations import tasks
from apps.recommendations.engine import RecommendationMixer, RecommendationStrategy
from apps.recommendations.models import (
    FrequentlyBoughtTogetherRule,
    ProductView,
    SearchLog,
)

RECS = f"{API}/recommendations"


class RecommendationTests(ApiTestCase):
    def slugs(self, url, client=None, **headers):
        return [r["slug"] for r in self.rows((client or self.anonymous).get(url, **headers))]

    def view(self, product, client=None, **headers):
        url = f"{API}/products/{product.slug}/track-view/"
        self.assertLess((client or self.anonymous).post(url, **headers).status_code, 300)

    def test_recently_viewed_is_per_visitor_and_newest_first(self):
        first, second = self.make_product(), self.make_product()
        me, someone = {"HTTP_X_SESSION_KEY": "visitor-1"}, {"HTTP_X_SESSION_KEY": "visitor-2"}
        for product in (first, second, first):
            self.view(product, **me)
        url = f"{RECS}/recently-viewed/"
        self.assertEqual(self.slugs(url, **me), [first.slug, second.slug])
        self.assertEqual(self.slugs(url, **someone), [])
        self.assertEqual(self.slugs(url), [])

    def test_a_product_taken_off_sale_leaves_cached_lists(self):
        product = self.make_product(total_sold=50)
        self.assertEqual(self.slugs(f"{RECS}/trending/"), [product.slug])
        Product.objects.update(status=ProductStatus.HIDDEN)
        self.assertEqual(self.slugs(f"{RECS}/trending/"), [])

    def test_trending_in_one_category(self):
        card = self.make_product(category="gpu")
        self.make_product(category="cpu")
        self.assertEqual(self.slugs(f"{RECS}/trending/?category=gpu"), [card.slug])
        self.fails(self.anonymous.get(f"{RECS}/trending/?category=nope"), 404)

    def test_a_small_first_request_does_not_shorten_the_next(self):
        for _ in range(4):
            self.make_product()
        self.assertEqual(len(self.slugs(f"{RECS}/trending/?limit=1")), 1)
        self.assertEqual(len(self.slugs(f"{RECS}/trending/?limit=4")), 4)

    def test_bought_together_and_similar_never_suggest_the_product_itself(self):
        product, partner = self.make_product(), self.make_product(category="cpu")
        FrequentlyBoughtTogetherRule.objects.create(primary=product, related=partner)
        for kind in ("similar", "frequently-bought-together"):
            self.assertNotIn(product.slug, self.slugs(f"{RECS}/{product.slug}/{kind}/"))
        self.assertEqual(
            self.slugs(f"{RECS}/{product.slug}/frequently-bought-together/")[0], partner.slug,
        )

    def test_a_new_product_suggests_parts_that_go_with_it_and_fit(self):
        for slug in ("cpu", "motherboard", "ram"):
            self.make_category(slug)
        seed_standard_rules()
        processor = self.make_product(category="cpu", specs={"socket": "AM5"})
        self.make_product(category="cpu", total_sold=99)
        self.make_product(category="motherboard", total_sold=90, specs={"socket": "LGA1700"})
        self.make_product(category="motherboard", total_sold=80, stock_quantity=0)
        first = self.make_product(category="motherboard", total_sold=9, specs={"socket": "AM5"})
        second = self.make_product(category="motherboard", total_sold=8, specs={"socket": "AM5"})
        memory = self.make_product(category="ram", total_sold=1)
        self.assertEqual(
            self.slugs(f"{RECS}/{processor.slug}/frequently-bought-together/"),
            [first.slug, memory.slug, second.slug],
        )
        # Nothing is known to go with a chair, so there is nothing to show.
        chair = self.make_product(category="chairs")
        self.make_product(category="chairs")
        self.assertEqual(self.slugs(f"{RECS}/{chair.slug}/frequently-bought-together/"), [])

    def test_personal_feed_needs_a_login(self):
        self.make_product()
        self.fails(self.anonymous.get(f"{RECS}/personalized/"), 401)
        self.assertTrue(self.slugs(f"{RECS}/personalized/", self.client_for(self.make_user())))

    def test_the_personal_feed_learns_from_similar_buyers(self):
        me, neighbour, stranger = self.make_user(), self.make_user(), self.make_user()
        seen = [self.make_product() for _ in range(3)]
        tip, other = self.make_product(), self.make_product(total_sold=99)
        for product in seen:
            self.view(product, self.client_for(me))
        for product in (*seen[:2], tip):
            self.make_delivered_item(neighbour, product)
        self.make_delivered_item(stranger, other)
        self.assertEqual(self.slugs(f"{RECS}/personalized/", self.client_for(me)), [tip.slug])

    def test_similar_products_share_specs_and_price_range(self):
        product = self.make_product(price=1000, specs={"socket": "AM5", "cores": 8})
        near = self.make_product(price=1500, specs={"socket": "AM5", "cores": 6})
        nearest = self.make_product(price=900, specs={"socket": "AM5", "cores": 8})
        self.make_product(price=9000, specs={"socket": "AM5", "cores": 8})
        self.make_product(price=1000, category="cpu", specs={"socket": "AM5", "cores": 8})
        self.assertEqual(
            self.slugs(f"{RECS}/{product.slug}/similar/"), [nearest.slug, near.slug],
        )

    def test_products_from_the_same_order_are_bought_together(self):
        product, partner = self.make_product(), self.make_product(category="cpu")
        item = self.make_delivered_item(self.make_user(), product)
        second = self.make_delivered_item(self.make_user(), partner)
        second.order = item.order
        second.save()
        url = f"{RECS}/{product.slug}/frequently-bought-together/"
        self.assertEqual(self.slugs(url)[0], partner.slug)

    def test_the_scheduled_jobs(self):
        user, product = self.make_user(), self.make_product()
        self.make_delivered_item(user, product)
        self.view(product, self.client_for(user))
        self.assertEqual(tasks.warm_trending_cache(), 1)
        self.assertEqual(tasks.warm_co_occurrence_cache(), 1)
        self.assertEqual(tasks.warm_all_personalized(), 1)
        self.assertEqual(tasks.purge_stale_product_views(), 0)
        ProductView.objects.update(viewed_at=timezone.now() - timedelta(days=91))
        self.assertEqual(tasks.purge_stale_product_views(), 1)

    def test_a_broken_strategy_does_not_break_the_mix(self):
        class Fixed(RecommendationStrategy):
            def __init__(self, *ids):
                self.ids = ids

            def get_recommendations(self, context, limit):
                if not self.ids:
                    raise RuntimeError("broken")
                return list(self.ids)

        mixer = RecommendationMixer([(Fixed(1, 2), 1.0), (Fixed(), 5.0), (Fixed(2, 3), 1.0)])
        self.assertEqual(mixer.get_mixed({}, 2), [2, 1])
        self.assertEqual(mixer.get_mixed({}, 0), [])


class SearchLogTests(ApiTestCase):
    def search(self, term):
        with self.captureOnCommitCallbacks(execute=True):
            self.ok(self.anonymous.get(f"{API}/search/", {"q": term}))

    def test_searches_are_counted(self):
        self.make_product(name="GeForce RTX 4070")
        for term in ("geforce", "GeForce ", "unobtainium"):
            self.search(term)
        self.assertEqual(SearchLog.objects.count(), 3)
        trending = self.ok(self.anonymous.get(f"{API}/search/trending/"))["results"]
        self.assertEqual(trending, [{"query": "geforce", "count": 2}])
        missed = f"{API}/search/zero-result/"
        self.fails(self.client_for(self.make_user()).get(missed), 403)
        rows = self.ok(self.client_for(self.make_admin()).get(missed))["results"]
        self.assertEqual(rows, [{"query": "unobtainium", "count": 1}])

    def test_misspelt_searches_still_find_something(self):
        card = self.make_product(name="GeForce RTX 4070", category="graphics-card")
        for typed, corrected in (
            ("gefroce", "geforce"), ("rtx4070", "rtx 4070"), ("Geforc rtx4070", "geforce rtx 4070"),
        ):
            with self.subTest(typed):
                response = self.anonymous.get(f"{API}/search/", {"q": typed})
                self.assertEqual([row["slug"] for row in self.rows(response)], [card.slug])
                self.assertEqual(response.json()["meta"]["corrected_query"], corrected)
                hints = self.ok(self.anonymous.get(f"{API}/search/suggestions/", {"q": typed}))
                self.assertEqual([row["slug"] for row in hints["products"]], [card.slug])
        response = self.anonymous.get(f"{API}/search/", {"q": "zzzzzz"})
        self.assertEqual(self.rows(response), [])
        self.assertIsNone(response.json()["meta"]["corrected_query"])

    def test_search_takes_the_filters_of_the_shop(self):
        self.make_category("cpu", spec_template=[
            {"key": "socket", "label": "Socket", "type": "str", "filter": True},
        ])
        cheap = self.make_product(name="Ryzen 5", category="cpu", price=100, specs={"socket": "AM5"})
        self.make_product(name="Ryzen 3", category="cpu", price=50, specs={"socket": "AM4"})
        self.make_product(name="Ryzen Laptop", category="laptop", price=900)
        sale = self.make_product(name="Ryzen 9", category="cpu", price=500, discounted_price=400)

        def find(query):
            rows = self.rows(self.anonymous.get(f"{API}/search/?q=ryzen&{query}"))
            return [row["slug"] for row in rows]

        self.assertEqual(find("category=cpu&spec__socket=AM5"), [cheap.slug])
        self.assertEqual(find("discount=true"), [sale.slug])
        self.assertEqual(find("ordering=newest")[0], sale.slug)
        self.assertEqual(find("ordering=price&min_price=60&max_price=450"), [cheap.slug, sale.slug])
        self.fails(self.anonymous.get(f"{API}/search/?q=ryzen&min_price=abc"), 400)
        facets = self.ok(self.anonymous.get(f"{API}/products/facets/?search=ryzen"))
        self.assertEqual(
            {row["slug"]: row["count"] for row in facets["categories"]}, {"cpu": 3, "laptop": 1},
        )

    def test_suggestions(self):
        card = self.make_product(name="GeForce RTX 4070")
        url = f"{API}/search/suggestions/"
        found = self.ok(self.anonymous.get(url, {"q": "rtx 40"}))["products"]
        self.assertEqual([row["slug"] for row in found], [card.slug])
        self.assertEqual(self.ok(self.anonymous.get(url, {"q": "r"}))["products"], [])
        self.ok(self.anonymous.get(url, {"q": "x" * 5000}))

    def test_suggestions_match_word_by_word_and_show_the_price(self):
        self.make_category("ram")
        kit = self.make_product(name="Vengeance 32GB", category="ram", price=900, discounted_price=800)
        self.make_product(name="Vengeance Keyboard", price=100)
        url = f"{API}/search/suggestions/"
        [found] = self.ok(self.anonymous.get(url, {"q": "ram vengeance"}))["products"]
        self.assertEqual(
            (found["slug"], found["price"], found["category"], found["image"]),
            (kit.slug, "800.00", "ram", None),
        )
