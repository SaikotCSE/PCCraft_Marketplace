"""Viewsets / APIViews for the products app.

Endpoint summary:

* Public catalog (mounted under ``/api/v1/products/``):
    - ``GET    /``              list, with filters (see :mod:`filters`).
    - ``GET    /facets/``       what the filters can offer for that list.
    - ``GET    /{slug}/``       product detail.
    - ``GET    /trending/``     top sellers in the last 30 days (fallback to
      ``total_sold`` when no orders exist yet).
    - ``GET, POST, DELETE /{slug}/stock-alert/``  a customer's request for an
      email when a sold-out product is back.

* Vendor catalog (mounted under ``/api/v1/vendor/products/``):
    - ``GET    /``              list the requesting vendor's products.
    - ``POST   /``              create a product (with optional images).
    - ``GET    /{slug}/``       vendor-only detail (also exposes drafts).
    - ``PATCH  /{slug}/``       update.
    - ``DELETE /{slug}/``       soft delete.
    - ``POST   /{slug}/images/``           append images.
    - ``DELETE /{slug}/images/{id}/``      remove an image.
    - ``POST   /{slug}/images/reorder/``   bulk reorder, payload ``{ids: [...]}``.
    - ``PATCH  /{slug}/images/{id}/set-primary/``.
"""
from __future__ import annotations

import logging
from datetime import timedelta

from django.db.models import Q, Sum
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.pagination import StandardResultsPagination
from apps.common.permissions import IsAdmin, IsApprovedVendor, IsCustomer
from apps.common.request import query_int
from apps.common.response import api_response
from apps.products.facets import build_facets
from apps.products.filters import ProductFilter
from apps.products.models import Product, ProductStatus, StockAlert
from apps.products.serializers import (
    AdminProductListSerializer,
    AdminProductModerateSerializer,
    ProductComparisonSerializer,
    ProductDetailSerializer,
    ProductImageSerializer,
    ProductListSerializer,
    ProductWriteSerializer,
)
from apps.products.services import (
    AdminProductService,
    AdminProductServiceError,
    ProductService,
    ProductServiceError,
)

logger = logging.getLogger(__name__)

# Strict, so that "images/reorder/" is never read as an image id.
_UUID = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"


# ====================================================================
# Public catalog
# ====================================================================
class PublicProductListView(viewsets.ReadOnlyModelViewSet):
    """``GET /api/v1/products/`` and ``GET /api/v1/products/{slug}/``."""

    serializer_class = ProductListSerializer
    permission_classes = (AllowAny,)
    lookup_field = "slug"
    filterset_class = ProductFilter

    def get_queryset(self):
        return Product.objects.public().for_cards()

    def retrieve(self, request: Request, *args, **kwargs) -> Response:
        return api_response(data=self.get_serializer(self.get_object()).data)

    def get_serializer_class(self):
        if self.action == "retrieve":
            return ProductDetailSerializer
        return super().get_serializer_class()

    @action(detail=False, methods=("get",), url_path="facets")
    def facets(self, request: Request) -> Response:
        """Filter options with counts, for the same parameters as the list."""
        return api_response(data=build_facets(request.query_params))

    @action(detail=False, methods=("get",), url_path="trending")
    def trending(self, request: Request) -> Response:
        """The 12 best sellers of the last 30 days.

        Topped up with all-time best sellers while there are few orders.
        """
        from apps.orders.models import OrderItem, OrderItemStatus

        limit = 12
        sold = dict(
            OrderItem.objects
            .filter(created_at__gte=timezone.now() - timedelta(days=30))
            .exclude(item_status=OrderItemStatus.CANCELLED)
            .values("product_id")
            .annotate(units=Sum("quantity"))
            .values_list("product_id", "units")
        )
        # Some may be off sale, so keep going down the ranking until 12 are
        # found; loading every product sold this month would be far slower.
        ranking = sorted(sold, key=sold.get, reverse=True)
        products = []
        for start in range(0, len(ranking), 4 * limit):
            batch = ranking[start:start + 4 * limit]
            found = self.get_queryset().in_bulk(batch)
            products += [found[pk] for pk in batch if pk in found]
            if len(products) >= limit:
                break
        products = products[:limit]
        if len(products) < limit:
            products += self.get_queryset().exclude(
                pk__in=[p.pk for p in products],
            ).order_by("-total_sold", "-created_at")[:limit - len(products)]
        return api_response(data=self.get_serializer(products, many=True).data)

    @action(
        detail=True, methods=("get", "post", "delete"), url_path="stock-alert",
        permission_classes=(IsAuthenticated, IsCustomer),
    )
    def stock_alert(self, request: Request, slug: str | None = None) -> Response:
        """One email when this product is back in stock: is it wanted, yes, no."""
        product = self.get_object()
        mine = StockAlert.objects.filter(user=request.user, product=product)
        if request.method == "POST":
            if product.is_in_stock:
                raise ValidationError("This product is in stock.")
            StockAlert.objects.get_or_create(user=request.user, product=product)
        elif request.method == "DELETE":
            mine.delete()
        return api_response(data={"subscribed": mine.exists()})

    @action(detail=True, methods=("post",), url_path="track-view")
    def track_view(self, request: Request, slug: str | None = None) -> Response:
        """Record a product-view event for the recommendations engine.

        Spec §7.3: ``POST /api/v1/products/{slug}/track-view/``. Accepts
        anonymous viewers -- the frontend supplies an ``X-Session-Key``
        header for session attribution when the user is not logged in.
        """
        from apps.recommendations.views import track_view_for_product

        return track_view_for_product(
            request,
            slug=slug or self.kwargs.get("slug", ""),
            session_key=request.headers.get("X-Session-Key", ""),
        )

    # ------------------------------------------------------------------
    # Module 12 — product comparison
    # ------------------------------------------------------------------
    # Cap the compare list at 4 items. The frontend enforces the same
    # limit, but the server side guards against a request that bypasses
    # the UI (e.g. someone hand-crafting a URL with 50 ids).
    COMPARE_MAX = 4

    @action(detail=False, methods=("get",), url_path="compare")
    def compare(self, request: Request) -> Response:
        """``GET /api/v1/products/compare/?ids=<slug>,<slug>,...``.

        Returns an aligned comparison payload (common rows + union of
        spec keys). Order is preserved from the ``ids`` query so the
        table columns match the order the user added them.

        Limits: 2 ≤ len(ids) ≤ 4. We return a 400 instead of silently
        dropping items so the frontend can surface a meaningful error
        toast instead of a "mysteriously missing column".
        """
        raw = (request.query_params.get("ids") or "").strip()
        if not raw:
            return api_response(
                status=status.HTTP_400_BAD_REQUEST,
                error={
                    "code": "validation_error",
                    "message": "Query param 'ids' is required (comma-separated slugs).",
                },
            )
        slugs = [s.strip() for s in raw.split(",") if s.strip()]
        # Dedupe while preserving order — comparing the same product
        # twice in the same table has no meaning.
        seen: set[str] = set()
        ordered_unique: list[str] = []
        for s in slugs:
            if s not in seen:
                seen.add(s)
                ordered_unique.append(s)
        slugs = ordered_unique

        if len(slugs) < 2:
            return api_response(
                status=status.HTTP_400_BAD_REQUEST,
                error={
                    "code": "validation_error",
                    "message": "Compare needs at least 2 products.",
                },
            )
        if len(slugs) > self.COMPARE_MAX:
            return api_response(
                status=status.HTTP_400_BAD_REQUEST,
                error={
                    "code": "validation_error",
                    "message": "Compare supports at most %d products." % self.COMPARE_MAX,
                },
            )

        qs = self.get_queryset().filter(slug__in=slugs)
        # Build a {slug: product} map then re-order so the response
        # matches the URL order (QuerySet has no insertion order
        # guarantee once we hit the DB).
        rows: dict[str, Product] = {p.slug: p for p in qs}
        missing = [s for s in slugs if s not in rows]
        if missing:
            return api_response(
                status=status.HTTP_404_NOT_FOUND,
                error={
                    "code": "not_found",
                    "message": "One or more products could not be found.",
                    "fields": {"missing_slugs": missing},
                },
            )

        products_in_order = [rows[s] for s in slugs]
        payload = ProductComparisonSerializer.build(products_in_order)
        data = ProductComparisonSerializer(payload, context={"request": request}).data
        return api_response(data=data, status=status.HTTP_200_OK)


# ====================================================================
# Vendor catalog
# ====================================================================
class VendorProductViewSet(viewsets.ModelViewSet):
    """``/api/v1/vendor/products/`` -- scoped to the requesting vendor."""

    queryset = Product.objects.none()  # for the API docs; see get_queryset
    permission_classes = (IsApprovedVendor,)
    parser_classes = (MultiPartParser, FormParser, JSONParser)
    serializer_class = ProductWriteSerializer
    lookup_field = "slug"
    http_method_names = ("get", "post", "patch", "delete", "head", "options")

    def get_queryset(self):
        return Product.objects.for_cards().filter(vendor__user=self.request.user)

    def list(self, request: Request, *args, **kwargs) -> Response:
        """The vendor's products; optional ``?status=`` and ``?search=``."""
        qs = self.get_queryset().order_by("-created_at")
        status_filter = request.query_params.get("status", "").strip()
        if status_filter:
            if status_filter not in ProductStatus.values:
                raise ValidationError(
                    {"status": ["Must be one of: %s." % ", ".join(ProductStatus.values)]}
                )
            qs = qs.filter(status=status_filter)
        term = request.query_params.get("search", "").strip()
        if term:
            qs = qs.filter(Q(name__icontains=term) | Q(sku__icontains=term))
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(
            ProductDetailSerializer(page, many=True, context={"request": request}).data
        )

    def retrieve(self, request, *args, **kwargs) -> Response:
        product = self.get_object()
        return api_response(
            data=ProductDetailSerializer(product, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def create(self, request: Request, *args, **kwargs) -> Response:
        return self._write(request)

    def partial_update(self, request: Request, *args, **kwargs) -> Response:
        return self._write(request, instance=self.get_object(), partial=True)


    def destroy(self, request, *args, **kwargs):
        product = self.get_object()
        ProductService.soft_delete(product)
        logger.info("products.soft_delete ok product_id=%s", product.pk)
        return api_response(
            data={"message": "Product deleted.", "id": str(product.id)},
            status=status.HTTP_200_OK,
        )

    # ------------------------------------------------------------------
    # Image actions
    # ------------------------------------------------------------------
    @action(detail=True, methods=("post",), url_path="images")
    def add_images(self, request: Request, slug: str) -> Response:
        product = self.get_object()
        files = request.FILES.getlist("images") or request.FILES.getlist("image")
        if not files:
            return api_response(
                status=status.HTTP_400_BAD_REQUEST,
                error={
                    "code": "no_images",
                    "message": "Provide at least one file via the 'images' field.",
                },
            )
        try:
            created = ProductService.add_images(product, files)
        except ProductServiceError as exc:
            return self._error(exc)
        return api_response(
            data=ProductImageSerializer(
                created, many=True, context={"request": request},
            ).data,
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=("post",),
        url_path="images/reorder",
    )
    def reorder_images(self, request: Request, slug: str) -> Response:
        product = self.get_object()
        ordered_ids = request.data.get("ids") or request.data.get("ordered_ids")
        if not isinstance(ordered_ids, list) or not ordered_ids:
            return api_response(
                status=status.HTTP_400_BAD_REQUEST,
                error={
                    "code": "validation_error",
                    "message": "Payload must be a non-empty 'ids' list.",
                },
            )
        try:
            ProductService.reorder_images(product, ordered_ids)
        except ProductServiceError as exc:
            return self._error(exc)
        return api_response(
            data={"message": "Reordered."}, status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=("delete",), url_path=rf"images/(?P<image_id>{_UUID})")
    def delete_image(self, request: Request, slug: str, image_id: str) -> Response:
        product = self.get_object()
        try:
            ProductService.delete_image(product, image_id)
        except ProductServiceError as exc:
            return self._error(exc)
        return api_response(data={"message": "Image removed."}, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=("patch",),
        url_path=rf"images/(?P<image_id>{_UUID})/set-primary",
    )
    def set_primary_image(self, request: Request, slug: str, image_id: str) -> Response:
        product = self.get_object()
        try:
            ProductService.set_primary_image(product, image_id)
        except ProductServiceError as exc:
            return self._error(exc)
        return api_response(data={"message": "Primary image updated."}, status=status.HTTP_200_OK)

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------
    def _write(
        self,
        request: Request,
        *,
        instance: Product | None = None,
        partial: bool = False,
    ) -> Response:
        serializer = ProductWriteSerializer(
            instance, data=request.data, partial=partial, context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        category, brand = data.pop("category", None), data.pop("brand", None)
        try:
            if instance is None:
                product = ProductService.create(
                    vendor=request.user.vendor_profile,
                    category=category,
                    brand=brand,
                    data=data,
                    images=request.FILES.getlist("images"),
                )
            else:
                product = ProductService.update(
                    instance, category=category, brand=brand, data=data,
                )
        except ProductServiceError as exc:
            return self._error(exc)

        product = self.get_queryset().get(pk=product.pk)
        return api_response(
            data=ProductDetailSerializer(product, context={"request": request}).data,
            status=status.HTTP_201_CREATED if instance is None else status.HTTP_200_OK,
        )

    @staticmethod
    def _error(exc: ProductServiceError) -> Response:
        code_to_status = {
            "duplicate_sku": status.HTTP_409_CONFLICT,
            "too_many_images": status.HTTP_400_BAD_REQUEST,
            "invalid_ids": status.HTTP_400_BAD_REQUEST,
            "not_found": status.HTTP_404_NOT_FOUND,
            "invalid_specs": status.HTTP_400_BAD_REQUEST,
            "invalid_image": status.HTTP_400_BAD_REQUEST,
            "product_hidden": status.HTTP_403_FORBIDDEN,
        }
        return api_response(
            status=code_to_status.get(exc.code, status.HTTP_400_BAD_REQUEST),
            error={"code": exc.code, "message": exc.message, "fields": exc.fields or {}},
        )


# ====================================================================
# Module 9 — admin product moderation
# ====================================================================
def _admin_product_error(exc) -> Response:
    return api_response(
        status=exc.http_status,
        error={
            "code": exc.code,
            "message": exc.message,
            "fields": exc.fields or {},
        },
    )


class AdminProductListView(APIView):
    """``GET /api/v1/admin/products/`` -- paginated admin product list."""

    permission_classes = (IsAuthenticated, IsAdmin)
    pagination_class = StandardResultsPagination

    def get(self, request: Request) -> Response:
        qs = AdminProductService.list_products(
            status=request.query_params.get("status", ""),
            vendor_id=query_int(request, "vendor_id"),
            search=request.query_params.get("search", ""),
            ordering=request.query_params.get("ordering") or "-created_at",
        )
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        data = AdminProductListSerializer(
            page if page is not None else qs,
            many=True,
            context={"request": request},
        ).data
        if page is not None:
            return paginator.get_paginated_response(data)
        return api_response(data=data)


class AdminProductDetailOrDeleteView(APIView):
    """``GET / DELETE /api/v1/admin/products/{id}/``."""

    permission_classes = (IsAuthenticated, IsAdmin)

    def get(self, request: Request, product_id) -> Response:
        try:
            product = AdminProductService.get_product(product_id)
        except AdminProductServiceError as exc:
            return _admin_product_error(exc)
        return api_response(
            data=ProductDetailSerializer(
                product, context={"request": request}
            ).data
        )

    def delete(self, request: Request, product_id) -> Response:
        reason = (
            (request.data or {}).get("reason", "")
            if isinstance(request.data, dict)
            else ""
        )
        try:
            product = AdminProductService.soft_delete(
                actor=request.user, product_id=product_id, reason=reason
            )
        except AdminProductServiceError as exc:
            return _admin_product_error(exc)
        return api_response(
            data=AdminProductListSerializer(
                product, context={"request": request}
            ).data,
            message="Product archived.",
        )


class AdminProductModerateView(APIView):
    """``PATCH /api/v1/admin/products/{id}/moderate/`` -- status flip.

    Allows admins to move a product through any ``ProductStatus`` value
    (draft → published → archived → suspended, etc.), which is broader than
    the binary hide/restore surface in ``/hide/`` and ``/restore/``.
    """

    permission_classes = (IsAuthenticated, IsAdmin)
    parser_classes = (JSONParser, FormParser)

    def patch(self, request: Request, product_id) -> Response:
        serializer = AdminProductModerateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            product = AdminProductService.moderate_status(
                actor=request.user,
                product_id=product_id,
                new_status=serializer.validated_data["status"],
                reason=serializer.validated_data.get("reason", ""),
            )
        except AdminProductServiceError as exc:
            return _admin_product_error(exc)
        return api_response(
            data=AdminProductListSerializer(
                product, context={"request": request}
            ).data,
            message="Product status updated.",
        )


# ====================================================================
# Module 9 — slug-keyed product moderation (per spec §3166-3172)
# ====================================================================
class _SlugProductActionView(APIView):
    """Shared base for slug-keyed admin product actions.

    The spec writes these endpoints as ``/admin/products/{slug}/hide/``,
    ``/admin/products/{slug}/restore/`` and ``DELETE
    /admin/products/{slug}/`` — distinct from the existing UUID-keyed
    ``/moderate/`` endpoint so the React admin UI can address products
    by their public slug (the field rendered in the table) without
    needing to surface the UUID.
    """

    permission_classes = (IsAuthenticated, IsAdmin)
    parser_classes = (JSONParser, FormParser)

    @staticmethod
    def _reason(request) -> str:
        if not isinstance(request.data, dict):
            return ""
        return (request.data.get("reason") or "").strip()

    def _by_slug(self, slug: str):
        return AdminProductService.get_product_by_slug(slug)


class AdminProductHideView(_SlugProductActionView):
    """``PATCH /api/v1/admin/products/{slug}/hide/`` — set status=HIDDEN.

    Body (optional): ``{"reason": "..."}`` recorded in the audit log.
    Idempotent: a product already HIDDEN returns the current row without
    rewriting the audit log twice.
    """

    def patch(self, request: Request, slug: str) -> Response:
        try:
            product = AdminProductService.hide(
                actor=request.user,
                product_id=AdminProductService.get_product_by_slug(slug).pk,
                reason=self._reason(request),
            )
        except AdminProductServiceError as exc:
            return _admin_product_error(exc)
        return api_response(
            data=AdminProductListSerializer(
                product, context={"request": request}
            ).data,
            message="Product hidden.",
        )


class AdminProductRestoreView(_SlugProductActionView):
    """``PATCH /api/v1/admin/products/{slug}/restore/`` — set status=ACTIVE.

    Body (optional): ``{"reason": "..."}`` recorded in the audit log.
    """

    def patch(self, request: Request, slug: str) -> Response:
        try:
            product = AdminProductService.restore(
                actor=request.user,
                product_id=AdminProductService.get_product_by_slug(slug).pk,
                reason=self._reason(request),
            )
        except AdminProductServiceError as exc:
            return _admin_product_error(exc)
        return api_response(
            data=AdminProductListSerializer(
                product, context={"request": request}
            ).data,
            message="Product restored.",
        )


class AdminProductHardDeleteView(_SlugProductActionView):
    """``DELETE /api/v1/admin/products/{slug}/`` — permanent removal.

    Distinct from the UUID-keyed DELETE which performs a *soft* delete
    (archive). The slug-keyed variant honors the spec line 3171
    "(hard delete — requires admin confirmation)" and is gated behind
    the page's confirm dialog.

    Body (optional): ``{"reason": "..."}`` recorded in the audit log.
    """

    @extend_schema(operation_id="admin_products_destroy_permanently")
    def delete(self, request: Request, slug: str) -> Response:
        try:
            snapshot = AdminProductService.hard_delete(
                actor=request.user,
                product_id=AdminProductService.get_product_by_slug(slug).pk,
                reason=self._reason(request),
            )
        except AdminProductServiceError as exc:
            return _admin_product_error(exc)
        return api_response(
            data=snapshot,
            message="Product permanently deleted.",
        )
