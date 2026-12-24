from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.core import mail
from django.utils import timezone

from apps.common.testing import API, ApiTestCase, png
from apps.orders.models import Order, ShippingAddress
from apps.orders.tasks import auto_cancel_stale_pending_payments


class OrderTestCase(ApiTestCase):
    """A buyer, and two vendors with one product each (1000 and 2000 taka)."""

    def setUp(self):
        super().setUp()
        self.user = self.make_user()
        self.buyer = self.client_for(self.user)
        self.address = self.make_address(self.user)
        self.products = [self.make_product(price=1000), self.make_product(price=2000)]
        self.vendors = [self.client_for(p.vendor.user) for p in self.products]
        self.admin = self.client_for(self.make_admin())

    def place(self, method="COD", quantity=2) -> Order:
        for product in self.products:
            self.ok(self.buyer.post(
                f"{API}/cart/items/", {"product_id": str(product.pk), "quantity": quantity},
            ), 201)
        data = self.ok(self.buyer.post(f"{API}/orders/", {
            "address_id": str(self.address.pk), "payment_method": method,
        }), 201)
        return Order.objects.get(order_number=data["order_number"])

    def item(self, order, index):
        return order.items.get(product=self.products[index])

    def move(self, order, index, status, **extra):
        return self.vendors[index].patch(
            f"{API}/vendor/orders/items/{self.item(order, index).pk}/status/",
            {"status": status, **extra},
        )

    def deliver(self, order, *indexes):
        for index in indexes or (0, 1):
            for status in ("PROCESSING", "SHIPPED", "DELIVERED"):
                self.ok(self.move(order, index, status))

    def pay(self, order):
        self.ok(self.buyer.post(f"{API}/orders/{order.order_number}/pay/", {"trx_id": "TRX123"}))

    def assertStock(self, *expected):
        for product in self.products:
            product.refresh_from_db()
        self.assertEqual([p.stock_quantity for p in self.products], list(expected))

    def assertOrder(self, order, **expected):
        order.refresh_from_db()
        self.assertEqual({key: getattr(order, key) for key in expected}, expected)


class CheckoutTests(OrderTestCase):
    def test_order_reserves_stock_and_empties_the_cart(self):
        order = self.place()
        self.assertStock(8, 8)
        self.assertEqual(order.subtotal, 6000)
        self.assertEqual(order.total, order.subtotal + order.shipping_fee + order.tax)
        self.assertEqual(self.ok(self.buyer.get(f"{API}/cart/"))["item_count"], 0)

    def test_order_numbers_are_unique_and_count_up(self):
        first, second = self.place(quantity=1), self.place(quantity=1)
        self.assertEqual(
            int(second.order_number.rsplit("-", 1)[1]),
            int(first.order_number.rsplit("-", 1)[1]) + 1,
        )

    def test_stock_can_run_out_between_cart_and_checkout(self):
        self.ok(self.buyer.post(
            f"{API}/cart/items/", {"product_id": str(self.products[0].pk), "quantity": 5},
        ), 201)
        type(self.products[0]).objects.filter(pk=self.products[0].pk).update(stock_quantity=1)
        self.fails(self.buyer.post(f"{API}/orders/", {
            "address_id": str(self.address.pk), "payment_method": "COD",
        }), 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_someone_elses_address_and_order_are_refused(self):
        order = self.place()
        stranger = self.client_for(self.make_user())
        self.fails(stranger.get(f"{API}/orders/{order.order_number}/"), 404)
        self.fails(stranger.post(f"{API}/orders/", {
            "address_id": str(self.address.pk), "payment_method": "COD",
        }), 400)

    def test_the_buyer_gets_a_confirmation(self):
        for method, words in (("COD", "when the courier arrives"), ("BKASH", "within 30 minutes")):
            with self.subTest(method):
                with self.emails():
                    order = self.place(method, quantity=1)
                self.assertEqual(mail.outbox[-1].to, [self.user.email])
                self.assertIn(order.order_number, mail.outbox[-1].subject)
                self.assertIn(words, mail.outbox[-1].body)

    def test_history_can_be_sorted_oldest_first(self):
        first, second = self.place(quantity=1), self.place(quantity=1)
        rows = self.rows(self.buyer.get(f"{API}/orders/?ordering=created_at"))
        self.assertEqual(
            [row["order_number"] for row in rows], [first.order_number, second.order_number],
        )


class AddressTests(ApiTestCase):
    ADDRESS = {
        "label": "Home", "full_name": "Rahim", "phone": "01712345678",
        "street_address": "1 Road", "city": "Dhaka", "district": "Dhaka",
    }

    def setUp(self):
        super().setUp()
        self.buyer = self.client_for(self.make_user())
        self.url = f"{API}/addresses/"

    def add(self, **changes):
        return self.ok(self.buyer.post(self.url, {**self.ADDRESS, **changes}), 201)

    def default(self):
        return [row["id"] for row in self.ok(self.buyer.get(self.url)) if row["is_default"]]

    def test_there_is_always_one_default(self):
        home, office = self.add(is_default=True), self.add(label="Office")
        self.assertEqual(self.default(), [home["id"]])
        self.ok(self.buyer.post(f"{self.url}{office['id']}/set-default/"))
        self.assertEqual(self.default(), [office["id"]])
        self.ok(self.buyer.patch(f"{self.url}{home['id']}/", {"is_default": True}))
        self.assertEqual(self.default(), [home["id"]])

    def test_editing_and_deleting(self):
        home = self.add()
        url = f"{self.url}{home['id']}/"
        self.assertEqual(self.ok(self.buyer.patch(url, {"city": "Khulna"}))["city"], "Khulna")
        self.fails(self.buyer.patch(url, {"phone": "call me"}), 400)
        self.assertEqual(self.ok(self.buyer.get(url))["phone"], "01712345678")
        self.fails(self.buyer.delete(url), 400)  # the only one is kept
        office = self.add(label="Office")
        self.ok(self.buyer.delete(url))
        self.fails(self.buyer.get(url), 404)
        self.assertEqual(self.default(), [office["id"]])

    def test_addresses_are_private(self):
        url = f"{self.url}{self.add()['id']}/"
        stranger = self.client_for(self.make_user())
        for reply in (stranger.get(url), stranger.patch(url, {"city": "X"}), stranger.delete(url),
                      stranger.post(f"{url}set-default/")):
            self.fails(reply, 404)
        self.assertEqual(ShippingAddress.objects.get().city, "Dhaka")


class FulfilmentTests(OrderTestCase):
    def test_order_is_delivered_only_when_every_vendor_delivered(self):
        order = self.place()
        self.deliver(order, 0)
        self.assertOrder(order, status="PROCESSING")
        self.deliver(order, 1)
        self.assertOrder(order, status="DELIVERED", payment_status="PENDING")
        self.ok(self.vendors[0].post(
            f"{API}/vendor/orders/items/{self.item(order, 0).pk}/cod-collect/",
        ))
        self.assertOrder(order, payment_status="PAID")

    def test_vendors_only_touch_their_own_lines(self):
        order = self.place()
        error = self.fails(self.vendors[1].patch(
            f"{API}/vendor/orders/items/{self.item(order, 0).pk}/status/",
            {"status": "PROCESSING"},
        ), 404)
        self.assertIn("not found in your store", error["message"])

    def test_a_vendor_sees_only_their_share_of_an_order(self):
        order = self.place()
        url = f"{API}/vendor/orders/{order.order_number}/"
        shown = self.ok(self.vendors[0].get(url))
        self.assertEqual([i["product_id"] for i in shown["items"]], [str(self.products[0].pk)])
        self.assertEqual(Decimal(shown["vendor_subtotal"]), 2000)
        self.assertNotIn("total", shown)
        stranger = self.client_for(self.make_vendor().user)
        self.fails(stranger.get(url), 404)
        self.fails(stranger.post(
            f"{API}/vendor/orders/items/{self.item(order, 0).pk}/cod-collect/",
        ), 404)

    def test_steps_cannot_be_skipped(self):
        self.fails(self.move(self.place(), 0, "DELIVERED"), 400)

    def test_online_order_waits_for_payment(self):
        order = self.place("BKASH")
        self.fails(self.move(order, 0, "PROCESSING"), 400)
        self.pay(order)
        self.assertOrder(order, status="CONFIRMED", payment_status="PAID")
        self.ok(self.move(order, 0, "PROCESSING"))

    def test_buyer_cannot_mark_an_order_paid(self):
        order = self.place("BKASH")
        url = f"{API}/orders/{order.order_number}/mark-paid/"
        self.fails(self.buyer.post(url), 403)
        self.assertOrder(order, payment_status="PENDING")
        self.ok(self.admin.post(url))
        self.assertOrder(order, payment_status="PAID", status="CONFIRMED")
        self.fails(self.admin.post(f"{API}/orders/NOPE/mark-paid/"), 404)

    def test_paying(self):
        cash, online = self.place("COD", 1), self.place("CARD", 1)
        url = f"{API}/orders/{online.order_number}/pay/"
        self.fails(self.buyer.post(url, {}), 400)
        self.fails(self.client_for(self.make_user()).post(url, {"trx_id": "TRX123"}), 404)
        self.fails(self.buyer.post(
            f"{API}/orders/{cash.order_number}/pay/", {"trx_id": "TRX123"},
        ), 400)
        self.pay(online)
        self.assertOrder(online, payment_status="PAID", payment_trx_id="TRX123")

    def test_admins_see_every_order(self):
        order = self.place()
        url = f"{API}/admin/orders/"
        self.fails(self.buyer.get(url), 403)
        rows = self.rows(self.admin.get(url, {"search": order.order_number}))
        self.assertEqual([row["order_number"] for row in rows], [order.order_number])
        self.assertEqual(
            len(self.ok(self.admin.get(f"{url}{order.order_number}/"))["items"]), 2,
        )
        self.fails(self.admin.get(f"{url}NOPE/"), 404)


class CancellationTests(OrderTestCase):
    def test_buyer_cancels_an_unpaid_order(self):
        order = self.place()
        self.ok(self.buyer.post(f"{API}/orders/{order.order_number}/cancel/"))
        self.assertOrder(order, status="CANCELLED", payment_status="PENDING")
        self.assertStock(10, 10)

    def test_vendor_cancels_one_line_of_a_paid_order(self):
        order = self.place("BKASH")
        self.pay(order)
        self.ok(self.move(order, 0, "CANCELLED"))
        self.assertStock(10, 8)
        line, vat = Decimal(2000), order.tax * 2000 / order.subtotal
        self.assertOrder(order, status="CONFIRMED", payment_status="PAID",
                         refunded_amount=line + vat)
        with self.emails():
            self.ok(self.buyer.post(f"{API}/orders/{order.order_number}/cancel/"))
        self.assertOrder(order, status="CANCELLED", payment_status="REFUNDED",
                         refunded_amount=order.total)
        self.assertStock(10, 10)

    def test_vendor_cancels_one_line_of_an_unpaid_order(self):
        order = self.place()
        total = order.total
        self.ok(self.move(order, 0, "CANCELLED"))
        order.refresh_from_db()
        self.assertLess(order.total, total)
        self.assertEqual(order.refunded_amount, 0)

    def test_unpaid_online_orders_expire_but_cash_orders_do_not(self):
        cash, online = self.place("COD", 1), self.place("CARD", 1)
        Order.objects.update(created_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(auto_cancel_stale_pending_payments(), 1)
        self.assertOrder(online, status="CANCELLED")
        self.assertOrder(cash, status="PENDING_PAYMENT")
        self.assertStock(9, 9)

    def test_vendor_list_filters(self):
        order = self.place()
        url = f"{API}/vendor/orders/"
        vendor, name = self.vendors[0], self.products[0].name
        for query, found in (
            ({"search": order.order_number[-6:]}, 1),
            ({"search": name}, 1),
            ({"search": self.products[1].name + " x"}, 0),
            ({"date_to": "2020-01-01"}, 0),
            ({"status": "CONFIRMED", "ordering": "created_at"}, 1),
            ({"status": "SHIPPED"}, 0),
        ):
            with self.subTest(query):
                self.assertEqual(len(self.ok(vendor.get(url, query))), found)
        self.fails(vendor.get(url, {"status": "NOPE"}), 400)


class ReturnTests(OrderTestCase):
    def test_return_is_refunded_once_by_an_admin(self):
        order = self.place("BKASH")
        self.pay(order)
        self.deliver(order)
        item = self.item(order, 0)
        opened = self.ok(self.buyer.post(f"{API}/orders/items/{item.pk}/return/", {
            "reason": "DAMAGED", "description": "It arrived with a cracked corner.",
            "images": [png("my name.png")],
        }, format="multipart"), 201)
        self.assertNotIn("my name", str(opened["evidence"]))
        self.assertOrder(order, status="RETURN_REQUESTED")

        for client, listing in (
            (self.vendors[0], "vendor/returns"), (self.admin, "admin/returns"),
        ):
            for term, found in ((opened["return_number"], 1), ("no such thing", 0)):
                rows = self.ok(client.get(f"{API}/{listing}/", {"search": term}))
                self.assertEqual(len(rows), found)

        vendor, url = self.vendors[0], f"{API}/vendor/returns/{opened['id']}"
        refund = f"{API}/admin/returns/{opened['id']}"
        self.ok(vendor.patch(f"{url}/review/", {"action": "approve"}))
        self.ok(self.buyer.post(
            f"{API}/returns/{opened['id']}/ship-back/", {"tracking_number": "BACK1"},
        ))
        self.fails(self.admin.patch(f"{refund}/process-refund/"), 400)
        shown = self.ok(self.buyer.get(f"{API}/returns/{opened['id']}/"))
        self.assertEqual(shown["tracking_number_return"], "BACK1")
        self.fails(self.client_for(self.make_user()).get(f"{API}/returns/{opened['id']}/"), 404)
        self.assertEqual(len(self.rows(self.buyer.get(f"{API}/returns/"))), 1)
        self.ok(vendor.patch(f"{url}/mark-received/"))
        self.fails(vendor.patch(f"{refund}/process-refund/"), 403)
        self.ok(self.admin.patch(f"{refund}/process-refund/"))
        done = self.ok(self.admin.patch(f"{refund}/confirm-refund/"))
        order.refresh_from_db()
        self.assertEqual(order.refunded_amount, Decimal(done["refund_amount"]))
        self.assertGreater(order.refunded_amount, 0)
        self.fails(self.admin.patch(f"{refund}/confirm-refund/"), 400)

    def test_a_refused_return_and_its_emails(self):
        order = self.place()
        self.deliver(order)
        with self.emails():
            opened = self.ok(self.buyer.post(
                f"{API}/orders/items/{self.item(order, 0).pk}/return/",
                {"reason": "DAMAGED", "description": "It arrived with a cracked corner."},
            ), 201)
        self.assertIn(opened["return_number"], mail.outbox[-1].subject)
        url = f"{API}/vendor/returns/{opened['id']}"
        self.fails(self.vendors[1].patch(f"{url}/review/", {"action": "approve"}), 404)
        self.fails(self.vendors[0].patch(f"{url}/review/", {"action": "reject"}), 400)
        with self.emails():
            self.ok(self.vendors[0].patch(
                f"{url}/review/", {"action": "reject", "reason": "Used for a year"},
            ))
        self.assertIn("Used for a year", mail.outbox[-1].body)
        self.fails(self.buyer.post(
            f"{API}/returns/{opened['id']}/ship-back/", {"tracking_number": "B1"},
        ), 400)

    def test_undelivered_items_cannot_be_returned(self):
        item = self.item(self.place(), 0)
        self.fails(self.buyer.post(f"{API}/orders/items/{item.pk}/return/", {
            "reason": "DAMAGED", "description": "It arrived with a cracked corner.",
        }), 400)
