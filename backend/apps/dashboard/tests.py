from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from apps.common.testing import API, ApiTestCase
from apps.orders.models import Order, OrderItemStatus, OrderStatus

ADMIN = f"{API}/dashboard"
VENDOR = f"{API}/vendor/dashboard"


class DashboardTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.buyer = self.make_user()
        self.product = self.make_product(price=1000)
        self.other = self.make_product(price=500)
        self.admin = self.client_for(self.make_admin())
        self.vendor = self.client_for(self.product.vendor.user)

    def sell(self, product=None, quantity=1):
        return self.make_delivered_item(self.buyer, product or self.product, quantity)

    def revenue(self):
        return (
            self.ok(self.admin.get(f"{ADMIN}/overview/"))["total_revenue"],
            self.ok(self.vendor.get(f"{VENDOR}/overview/"))["total_revenue_all_time"],
        )

    def test_revenue_leaves_out_what_was_not_kept(self):
        self.sell(quantity=2)
        self.sell(self.other)
        self.assertEqual(self.revenue(), (2500.0, 2000.0))
        cancelled = self.sell()
        Order.objects.filter(pk=cancelled.order_id).update(status=OrderStatus.CANCELLED)
        waiting = self.sell()
        Order.objects.filter(pk=waiting.order_id).update(status=OrderStatus.PENDING_PAYMENT)
        self.assertEqual(self.revenue(), (2500.0, 2000.0))
        line = self.sell()
        line.item_status = OrderItemStatus.CANCELLED
        line.save()
        Order.objects.filter(pk=line.order_id).update(refunded_amount=1000)
        self.assertEqual(self.revenue(), (2500.0, 2000.0))

    def test_orders_are_counted_by_status(self):
        for status in (OrderStatus.DELIVERED, OrderStatus.DELIVERED, OrderStatus.CANCELLED):
            Order.objects.filter(pk=self.sell().order_id).update(status=status)
        overview = self.ok(self.admin.get(f"{ADMIN}/overview/"))
        self.assertEqual(overview["orders_by_status"], {"DELIVERED": 2, "CANCELLED": 1})

    def test_charts_have_one_entry_per_day(self):
        old = self.sell()
        Order.objects.filter(pk=old.order_id).update(created_at=timezone.now() - timedelta(days=3))
        self.sell()
        series = self.ok(self.admin.get(f"{ADMIN}/revenue-over-time/?range=7d"))["series"]
        self.assertEqual([day["revenue"] for day in series], [0, 0, 0, 1000.0, 0, 0, 1000.0])
        self.assertEqual(series[-1]["date"], timezone.localdate().isoformat())

    def test_top_products(self):
        self.sell(quantity=1)
        self.sell(self.other, quantity=5)
        items = self.ok(self.admin.get(f"{ADMIN}/top-products/"))["items"]
        self.assertEqual([i["slug"] for i in items], [self.other.slug, self.product.slug])

    def test_the_other_admin_charts(self):
        self.sell(quantity=3)
        self.sell(self.other)
        vendors = self.ok(self.admin.get(f"{ADMIN}/top-vendors/"))["items"]
        self.assertEqual([row["revenue"] for row in vendors], [3000.0, 500.0])
        shares = self.ok(self.admin.get(f"{ADMIN}/category-distribution/"))["items"]
        self.assertEqual([(row["name"], row["products"]) for row in shares], [("Gpu", 2)])
        growth = self.ok(self.admin.get(f"{ADMIN}/user-growth/?range=7d"))
        self.assertEqual(growth["by_role"], {"customer": 1, "vendor": 2, "admin": 1})
        self.assertEqual(growth["series"][-1]["users"], 4)
        orders = self.ok(self.admin.get(f"{ADMIN}/orders-over-time/?range=7d"))["series"]
        self.assertEqual(sum(day["orders"] for day in orders), 2)

    def test_the_charts_of_a_vendor(self):
        vendor = self.product.vendor
        cooler = self.make_product(vendor=vendor, category="cooler", price=250, stock_quantity=1)
        self.sell(quantity=3)
        self.sell(cooler, quantity=4)
        self.sell(self.other)  # another store's

        def rows(name):
            data = self.ok(self.vendor.get(f"{VENDOR}/{name}/"))
            return data if isinstance(data, list) else data.get("items", data.get("series"))

        self.assertEqual(
            [(row["slug"], row["revenue"]) for row in rows("top-products")],
            [(self.product.slug, 3000.0), (cooler.slug, 1000.0)],
        )
        self.assertEqual([row["slug"] for row in rows("low-stock")], [cooler.slug])
        self.assertEqual(
            [(row["name"], row["percentage"]) for row in rows("category-breakdown")],
            [("Gpu", 75.0), ("Cooler", 25.0)],
        )
        self.assertEqual(rows("revenue-over-time")[-1]["revenue"], 4000.0)

    def test_each_dashboard_is_private(self):
        for client in (self.client_for(self.buyer), self.vendor):
            self.fails(client.get(f"{ADMIN}/overview/"), 403)
        self.fails(self.client_for(self.buyer).get(f"{VENDOR}/overview/"), 403)
        self.fails(self.anonymous.get(f"{ADMIN}/overview/"), 401)
