"""The pages of the shop that search engines should know."""
from __future__ import annotations

from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.sitemaps import Sitemap

from apps.accounts.models import VendorProfile
from apps.categories.models import Category
from apps.products.models import Product


class ShopSitemap(Sitemap):
    """Addresses on the website, which may be on another host than the API."""

    limit = 5000

    def get_urls(self, page=1, site=None, protocol=None):
        site = urlsplit(settings.FRONTEND_URL)
        return self._urls(page, site.scheme, site.netloc)


class PageSitemap(ShopSitemap):
    def items(self):
        return ["/", "/products", "/categories", "/brands", "/pc-builder", "/help"]

    def location(self, item):
        return item


class CategorySitemap(ShopSitemap):
    def items(self):
        return Category.objects.filter(is_active=True).order_by("pk").only("slug", "updated_at")

    def location(self, category):
        return f"/products?category={category.slug}"

    def lastmod(self, category):
        return category.updated_at


class ProductSitemap(ShopSitemap):
    def items(self):
        return Product.objects.public().order_by("pk").only("slug", "updated_at")

    def location(self, product):
        return f"/products/{product.slug}"

    def lastmod(self, product):
        return product.updated_at


class StoreSitemap(ShopSitemap):
    def items(self):
        return VendorProfile.public().order_by("pk").only("store_slug", "updated_at")

    def location(self, store):
        return f"/vendors/{store.store_slug}"

    def lastmod(self, store):
        return store.updated_at


SITEMAPS = {
    "pages": PageSitemap,
    "categories": CategorySitemap,
    "products": ProductSitemap,
    "stores": StoreSitemap,
}
