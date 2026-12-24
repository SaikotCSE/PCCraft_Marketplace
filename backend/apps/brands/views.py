"""Views for the brands app.

Endpoint summary (mounted under ``/api/v1/brands/``):

* ``GET    /``           — public; optional ``?featured=1`` filter.
* ``POST   /``           — admin only.
* ``GET    /{slug}/``    — public; single brand detail.
* ``PATCH  /{slug}/``    — admin only.
* ``DELETE /{slug}/``    — admin only; soft delete (refuses if products reference).

The writes are those of ``/api/v1/admin/brands/``.
"""
from __future__ import annotations

from django.db.models import Count
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response

from apps.brands.admin_views import AdminBrandCollectionView, AdminBrandDetailView
from apps.brands.models import Brand
from apps.brands.serializers import BrandDetailSerializer, BrandListSerializer
from apps.common.response import api_response
from apps.products.models import Product


# ====================================================================
# Collection
# ====================================================================
class BrandCollectionView(AdminBrandCollectionView):
    """``GET /`` public; ``POST /`` admin only."""

    def get_permissions(self):
        return [AllowAny()] if self.request.method == "GET" else super().get_permissions()

    def get(self, request: Request) -> Response:
        qs = Brand.objects.order_by("display_order", "name")
        if request.query_params.get("featured", "").lower() in {"1", "true", "yes"}:
            qs = qs.filter(is_featured=True)
        counts = dict(
            Product.objects.public()
            .order_by()
            .values("brand_id")
            .annotate(n=Count("pk"))
            .values_list("brand_id", "n")
        )
        brands = list(qs)
        for brand in brands:
            brand.product_count = counts.get(brand.pk, 0)
        data = BrandListSerializer(brands, many=True, context={"request": request}).data
        return api_response(data=data, status=status.HTTP_200_OK)



# ====================================================================
# Detail
# ====================================================================
class BrandDetailView(AdminBrandDetailView):
    """``GET /api/v1/brands/{slug}/`` public; ``PATCH``, ``DELETE`` admin only."""

    def get_permissions(self):
        return [AllowAny()] if self.request.method == "GET" else super().get_permissions()

    def get(self, request: Request, slug: str) -> Response:
        try:
            brand = Brand.objects.get(slug=slug)
        except Brand.DoesNotExist:
            return api_response(
                status=status.HTTP_404_NOT_FOUND,
                error={"code": "not_found", "message": "Brand not found."},
            )
        return api_response(
            data=BrandDetailSerializer(brand, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )
