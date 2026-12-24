"""Views for the categories app.

Endpoint summary (mounted under ``/api/v1/categories/``):

* ``GET    /``           — public; tree view by default, ``?flat=1`` for list.
* ``POST   /``           — admin only.
* ``GET    /{slug}/``    — public; single category detail.
* ``PATCH  /{slug}/``    — admin only.
* ``DELETE /{slug}/``    — admin only; soft delete.

Vendors do not create categories — they pick from the admin-curated
tree when listing products. The writes are those of
``/api/v1/admin/categories/``.
"""
from __future__ import annotations

from django.db.models import Count
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response

from apps.categories.admin_views import (
    AdminCategoryCollectionView,
    AdminCategoryDetailView,
)
from apps.categories.models import Category
from apps.categories.serializers import CategoryDetailSerializer, CategoryListSerializer
from apps.categories.services import category_tree
from apps.common.response import api_response
from apps.products.models import Product


# ====================================================================
# Collection: GET (tree/list) + POST (admin create)
# ====================================================================
class CategoryCollectionView(AdminCategoryCollectionView):
    """``GET /`` public tree (or flat); ``POST /`` admin-only create."""

    def get_permissions(self):
        return [AllowAny()] if self.request.method == "GET" else super().get_permissions()

    def get(self, request: Request) -> Response:
        if request.query_params.get("flat", "").lower() in {"1", "true", "yes"}:
            counts = dict(
                Product.objects.public()
                .order_by()
                .values("category_id")
                .annotate(n=Count("pk"))
                .values_list("category_id", "n")
            )
            categories = list(
                Category.objects.select_related("parent").order_by("display_order", "name")
            )
            for category in categories:
                category.product_count = counts.get(category.pk, 0)
            data = CategoryListSerializer(
                categories, many=True, context={"request": request},
            ).data
            return api_response(data=data, status=status.HTTP_200_OK)

        return api_response(data=category_tree(request), status=status.HTTP_200_OK)



# ====================================================================
# Detail: GET public, PATCH/DELETE admin
# ====================================================================
class CategoryDetailView(AdminCategoryDetailView):
    """``GET /api/v1/categories/{slug}/`` public; ``PATCH``, ``DELETE`` admin only."""

    def get_permissions(self):
        return [AllowAny()] if self.request.method == "GET" else super().get_permissions()

    def get(self, request: Request, slug: str) -> Response:
        try:
            category = Category.objects.select_related("parent").get(slug=slug)
        except Category.DoesNotExist:
            return api_response(
                status=status.HTTP_404_NOT_FOUND,
                error={"code": "not_found", "message": "Category not found."},
            )
        return api_response(
            data=CategoryDetailSerializer(category, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )
