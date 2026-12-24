from __future__ import annotations

from django.contrib import admin
from django.test import SimpleTestCase
from django.urls import reverse

from apps.common.cache import ResilientRedisCache
from apps.common.testing import API, ApiTestCase


class ApiShapeTests(ApiTestCase):
    def test_errors_use_the_envelope(self):
        for response, status in (
            (self.anonymous.get(f"{API}/products/nope/"), 404),
            (self.anonymous.get(f"{API}/no/such/route/"), 404),
            (self.anonymous.get(f"{API}/orders/"), 401),
            (self.anonymous.delete(f"{API}/products/"), 405),
        ):
            self.assertEqual(response.status_code, status)
            body = response.json()
            self.assertFalse(body["success"])
            self.assertTrue(body["error"]["code"] and body["error"]["message"])

    def test_lists_report_their_pages(self):
        for _ in range(3):
            self.make_product()
        meta = self.anonymous.get(f"{API}/products/?page_size=2").json()["meta"]["pagination"]
        self.assertEqual((meta["total_items"], meta["total_pages"]), (3, 2))

    def test_past_the_end_is_the_last_page(self):
        for _ in range(3):
            self.make_product()
        body = self.anonymous.get(f"{API}/products/?page_size=2&page=99").json()
        self.assertEqual((body["meta"]["pagination"]["page"], len(body["data"])), (2, 1))
        self.assertIsNone(body["meta"]["pagination"]["next"])
        self.fails(self.anonymous.get(f"{API}/products/?page=x"), 404)

    def test_garbage_in_the_query_is_not_a_server_error(self):
        self.make_product()
        admin_client = self.client_for(self.make_admin())
        for path in (
            "products/?min_price=abc&page=x", "products/?ordering=password",
            "search/?min_price=nan&vendor=x&page=0", "admin/orders/?vendor=x&date_from=x",
            "admin/products/?vendor_id=x&ordering=x", "admin/users/?role=x&ordering=x",
            "dashboard/revenue-over-time/?range=x", "admin/reviews/?rating=x",
        ):
            with self.subTest(path):
                self.assertLess(admin_client.get(f"{API}/{path}").status_code, 500)

    def test_schema_is_generated(self):
        self.assertEqual(self.client.get("/api/schema/").status_code, 200)


class DjangoAdminTests(ApiTestCase):
    def test_every_page_opens(self):
        self.make_delivered_item(self.make_user(), self.make_product())
        staff = self.make_user("admin", is_staff=True, is_superuser=True)
        self.client.force_login(staff)
        for model, model_admin in admin.site._registry.items():
            name = f"admin:{model._meta.app_label}_{model._meta.model_name}"
            with self.subTest(model._meta.label):
                self.assertEqual(self.client.get(reverse(f"{name}_changelist")).status_code, 200)
                row = model_admin.get_queryset(
                    type("Request", (), {"user": staff, "GET": {}})(),
                ).first()
                if row is not None:
                    page = self.client.get(reverse(f"{name}_change", args=[row.pk]))
                    self.assertEqual(page.status_code, 200)


class RedisOutageTests(SimpleTestCase):
    def test_an_unreachable_server_is_an_empty_cache(self):
        # Nothing listens on port 1.
        cache = ResilientRedisCache("redis://127.0.0.1:1/0", {
            "OPTIONS": {"socket_connect_timeout": 0.2, "socket_timeout": 0.2},
        })
        with self.assertLogs("apps.common.cache", "WARNING"):
            cache.set("a", 1)
            self.assertIsNone(cache.get("a"))
            self.assertEqual(cache.get("a", "nothing"), "nothing")
            self.assertEqual(cache.get_or_set("a", 5), 5)
            self.assertEqual(cache.get_many(["a", "b"]), {})
            self.assertEqual(cache.set_many({"a": 1}), ["a"])
            self.assertTrue(cache.add("a", 1))
            self.assertFalse(cache.touch("a"))
            self.assertFalse(cache.delete("a"))
            self.assertNotIn("a", cache)
            cache.delete_many(["a"])
