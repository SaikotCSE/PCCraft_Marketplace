from __future__ import annotations

from apps.brands.models import Brand
from apps.common.models import AuditLog
from apps.common.testing import API, ApiTestCase, png

ADMIN = f"{API}/admin/brands/"


class BrandTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.client_for(self.make_admin())

    def test_admin_creates_edits_and_deletes(self):
        made = self.ok(self.admin.post(ADMIN, {"name": "ASUS", "logo": png()}, format="multipart"), 201)
        self.assertEqual(made["slug"], "asus")
        self.assertTrue(self.ok(self.anonymous.get(f"{API}/brands/asus/"))["logo"])
        self.ok(self.admin.patch(f"{ADMIN}asus/", {"name": "Asus"}))
        self.ok(self.admin.delete(f"{ADMIN}asus/"))
        self.fails(self.anonymous.get(f"{API}/brands/asus/"), 404)
        self.ok(self.admin.patch(f"{ADMIN}asus/restore/"))
        self.ok(self.anonymous.get(f"{API}/brands/asus/"))

    def test_two_brands_cannot_share_a_slug(self):
        self.ok(self.admin.post(ADMIN, {"name": "ASUS"}), 201)
        response = self.admin.post(ADMIN, {"name": "Other", "slug": "asus"})
        self.assertIn(response.status_code, (400, 409))

    def test_a_logo_can_be_removed(self):
        self.ok(self.admin.post(ADMIN, {"name": "ASUS", "logo": png()}, format="multipart"), 201)
        shown = self.ok(self.admin.patch(f"{ADMIN}asus/", {"logo": ""}, format="multipart"))
        self.assertIsNone(shown["logo"])

    def test_only_admins_write(self):
        self.fails(self.client_for(self.make_user()).post(ADMIN, {"name": "ASUS"}), 403)
        self.fails(self.anonymous.post(ADMIN, {"name": "ASUS"}), 401)

    def test_the_public_address_takes_writes_from_admins_too(self):
        url = f"{API}/brands/"
        self.fails(self.anonymous.post(url, {"name": "ASUS"}), 401)
        self.fails(self.client_for(self.make_vendor().user).post(url, {"name": "ASUS"}), 403)
        self.ok(self.admin.post(url, {"name": "ASUS", "is_featured": True}), 201)
        self.fails(self.admin.patch(f"{url}asus/", {"name": ""}), 400)
        self.ok(self.admin.patch(f"{url}asus/", {"name": "Asus"}))
        self.assertEqual([b["name"] for b in self.ok(self.anonymous.get(f"{url}?featured=1"))], ["Asus"])
        self.ok(self.admin.delete(f"{url}asus/"))
        self.assertEqual(self.ok(self.anonymous.get(url)), [])
        self.assertEqual(
            set(AuditLog.objects.values_list("action", flat=True)),
            {"brand.create", "brand.update", "brand.soft_delete"},
        )

    def test_a_brand_with_products_cannot_be_erased(self):
        slug = self.make_product().brand.slug
        response = self.admin.delete(f"{ADMIN}{slug}/hard/")
        self.assertIn(response.status_code, (400, 409))
        self.assertTrue(Brand.objects.filter(slug=slug).exists())
