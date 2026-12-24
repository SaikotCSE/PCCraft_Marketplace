from __future__ import annotations

from apps.accounts.models import VendorStatus
from apps.common.testing import API, ApiTestCase
from apps.products.models import Product, ProductStatus

ITEMS = f"{API}/cart/items/"


class CartTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.buyer = self.client_for(self.make_user())
        self.product = self.make_product(price=500, stock_quantity=3)

    def add(self, quantity=1, product=None):
        return self.buyer.post(
            ITEMS, {"product_id": str((product or self.product).pk), "quantity": quantity},
        )

    def cart(self):
        return self.ok(self.buyer.get(f"{API}/cart/"))

    def test_adding_twice_raises_the_quantity(self):
        self.ok(self.add(1), 201)
        self.ok(self.add(2), 201)
        cart = self.cart()
        self.assertEqual((cart["item_count"], cart["subtotal"]), (3, "1500.00"))
        error = self.fails(self.add(1), 400)
        self.assertIn("Only 3", error["message"])

    def test_only_products_on_sale_can_be_added(self):
        for product in (
            self.make_product(status=ProductStatus.PAUSED),
            self.make_product(vendor=self.make_vendor(status=VendorStatus.PENDING)),
            self.make_product(stock_quantity=0),
        ):
            self.fails(self.add(1, product), 400)

    def test_a_product_taken_off_sale_leaves_the_subtotal(self):
        self.ok(self.add(2), 201)
        Product.objects.update(status=ProductStatus.PAUSED)
        cart = self.cart()
        self.assertTrue(cart["items"][0]["is_unavailable"])
        self.assertEqual(cart["subtotal"], "0.00")

    def test_zero_removes_the_line(self):
        line = self.ok(self.add(), 201)
        self.ok(self.buyer.patch(f"{ITEMS}{line['id']}/", {"quantity": 0}))
        self.assertEqual(self.cart()["items"], [])

    def test_carts_are_private(self):
        line = self.ok(self.add(), 201)
        stranger = self.client_for(self.make_user())
        self.fails(stranger.delete(f"{ITEMS}{line['id']}/"), 404)
        self.fails(self.anonymous.get(f"{API}/cart/"), 401)

    def test_size_does_not_change_the_number_of_queries(self):
        self.ok(self.add(), 201)
        with self.assertNumQueries(5):
            self.cart()
        for _ in range(4):
            self.ok(self.add(1, self.make_product()), 201)
        with self.assertNumQueries(5):
            self.cart()
