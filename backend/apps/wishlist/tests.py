from __future__ import annotations

from apps.common.testing import API, ApiTestCase
from apps.products.models import Product

ITEMS = f"{API}/wishlist/items/"


class WishlistTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.buyer = self.client_for(self.make_user())
        self.product = self.make_product()

    def add(self):
        return self.ok(self.buyer.post(ITEMS, {"product": str(self.product.pk)}), 201)

    def items(self):
        return self.ok(self.buyer.get(f"{API}/wishlist/"))["items"]

    def test_saving_twice_keeps_one_row(self):
        self.assertEqual(self.add()["id"], self.add()["id"])
        self.assertEqual(len(self.items()), 1)

    def test_move_to_cart(self):
        url = f"{ITEMS}{self.add()['id']}/move-to-cart/"
        self.fails(self.buyer.post(url, {"quantity": "lots"}), 400, "validation_error")
        self.assertEqual(self.ok(self.buyer.post(url, {}))["quantity"], 1)
        self.assertEqual(self.items(), [])

    def test_a_sold_out_product_stays_on_the_list(self):
        url = f"{ITEMS}{self.add()['id']}/move-to-cart/"
        Product.objects.update(stock_quantity=0)
        self.fails(self.buyer.post(url, {}), 400)
        self.assertTrue(self.items()[0]["is_unavailable"])
