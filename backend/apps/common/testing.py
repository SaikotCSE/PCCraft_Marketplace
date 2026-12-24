"""Shared base class and factories for the test suite."""
from __future__ import annotations

import io
import re
import shutil
import tempfile
from decimal import Decimal
from itertools import count

from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import CustomUser, UserRole, VendorProfile, VendorStatus
from apps.brands.models import Brand
from apps.categories.models import Category
from apps.orders.models import (
    Order,
    OrderItem,
    OrderItemStatus,
    OrderStatus,
    PaymentStatus,
    ShippingAddress,
)
from apps.products.models import Product, ProductStatus

API = "/api/v1"
PASSWORD = "Str0ng!pass9"
_numbers = count(1)


def png(name: str = "photo.png") -> SimpleUploadedFile:
    buffer = io.BytesIO()
    Image.new("RGB", (10, 10), "red").save(buffer, "PNG")
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


def pdf(name: str = "document.pdf") -> SimpleUploadedFile:
    body = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    return SimpleUploadedFile(name, body, content_type="application/pdf")


class ApiTestCase(TestCase):
    """Talks to the API like the frontend does; uploads go to a temp folder."""

    @classmethod
    def setUpClass(cls):
        cls._media = tempfile.mkdtemp(prefix="pccraft-test-")
        cls._media_setting = override_settings(
            MEDIA_ROOT=f"{cls._media}/media", PRIVATE_MEDIA_ROOT=f"{cls._media}/private",
        )
        cls._media_setting.enable()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._media_setting.disable()
        shutil.rmtree(cls._media, ignore_errors=True)

    def setUp(self):
        cache.clear()
        self.anonymous = APIClient()

    # -- factories --------------------------------------------------------
    @staticmethod
    def make_user(role: str = UserRole.CUSTOMER, **fields) -> CustomUser:
        number = next(_numbers)
        fields.setdefault("email", f"{role}{number}@example.com")
        fields.setdefault("full_name", f"{role.title()} {number}")
        fields.setdefault("is_verified", True)
        return CustomUser.objects.create_user(password=PASSWORD, role=role, **fields)

    @classmethod
    def make_admin(cls) -> CustomUser:
        return cls.make_user(UserRole.ADMIN, is_staff=True)

    @classmethod
    def make_vendor(cls, status: str = VendorStatus.APPROVED, **fields) -> VendorProfile:
        number = next(_numbers)
        return VendorProfile.objects.create(
            user=cls.make_user(UserRole.VENDOR),
            status=status,
            business_name=f"Business {number}",
            store_name=f"Store {number}",
            store_slug=f"store-{number}",
            **fields,
        )

    @staticmethod
    def make_category(slug: str = "gpu", **fields) -> Category:
        fields.setdefault("name", slug.replace("-", " ").title())
        return Category.objects.get_or_create(slug=slug, defaults=fields)[0]

    @classmethod
    def make_product(cls, vendor=None, category: str = "gpu", price=1000, **fields) -> Product:
        number = next(_numbers)
        brand, _ = Brand.objects.get_or_create(slug="acme", defaults={"name": "Acme"})
        fields.setdefault("name", f"Product {number}")
        fields.setdefault("stock_quantity", 10)
        fields.setdefault("status", ProductStatus.ACTIVE)
        return Product.objects.create(
            vendor=vendor or cls.make_vendor(),
            category=cls.make_category(category),
            brand=brand,
            base_price=Decimal(price),
            sku=f"SKU-{number}",
            **fields,
        )

    @staticmethod
    def make_address(user) -> ShippingAddress:
        return ShippingAddress.objects.create(
            user=user, full_name=user.full_name, phone="01712345678",
            street_address="1 Road", city="Dhaka", district="Dhaka", is_default=True,
        )

    @staticmethod
    def make_delivered_item(user, product, quantity: int = 1) -> OrderItem:
        total = product.base_price * quantity
        order = Order.objects.create(
            user=user, order_number=f"TEST-{next(_numbers)}",
            status=OrderStatus.DELIVERED, payment_status=PaymentStatus.PAID,
            shipping_address_snapshot={}, subtotal=total, total=total,
        )
        return OrderItem.objects.create(
            order=order, product=product, vendor=product.vendor,
            product_name_snapshot=product.name, product_slug_snapshot=product.slug,
            unit_price=product.base_price, quantity=quantity,
            item_status=OrderItemStatus.DELIVERED,
        )

    # -- requests ---------------------------------------------------------
    @staticmethod
    def client_for(user) -> APIClient:
        client = APIClient()
        client.force_authenticate(user)
        return client

    def ok(self, response, status: int = 200):
        """Check the status and the envelope, and return ``data``."""
        self.assertEqual(response.status_code, status, response.content[:500])
        body = response.json()
        self.assertTrue(body["success"], body)
        return body["data"]

    def fails(self, response, status: int, code: str | None = None) -> dict:
        """Check that the request was refused, and return ``error``."""
        self.assertEqual(response.status_code, status, response.content[:500])
        error = response.json()["error"]
        if code:
            self.assertEqual(error["code"], code)
        return error

    def rows(self, response) -> list:
        """The items of a list response."""
        data = self.ok(response)
        return data if isinstance(data, list) else data["results"]

    # -- email ------------------------------------------------------------
    def emails(self):
        """Run tasks queued on commit, so their emails reach ``mail.outbox``."""
        return self.captureOnCommitCallbacks(execute=True)

    @staticmethod
    def last_code() -> str:
        return re.search(r"\b(\d{6})\b", mail.outbox[-1].body).group(1)
