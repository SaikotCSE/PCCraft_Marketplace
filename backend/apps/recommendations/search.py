"""HTTP API for Module 11 — search, suggestions, trending, zero-result, analytics.

Endpoints (mounted under ``/api/v1/search/`` and ``/api/v1/analytics/``)::

    GET  /api/v1/search/                          — full-text + faceted search
    GET  /api/v1/search/suggestions/              — live autocomplete
    GET  /api/v1/search/trending/                 — top 10 queries (last 7 days)
    GET  /api/v1/search/zero-result/              — staff-only zero-result report
    GET  /api/v1/analytics/search/                — staff-only aggregate metrics

All endpoints return a single envelope shape. The pagination envelope for
``/search/`` mirrors the rest of the catalog so the React grid can hydrate
identically.
"""
from __future__ import annotations

import hashlib
from datetime import timedelta

from django.core.cache import cache
from django.db.models import Case, Count, Q, When
from django.utils import timezone
from rest_framework import permissions
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from apps.categories.models import Category
from apps.common.pagination import StandardResultsPagination
from apps.common.request import query_text
from apps.common.response import APIResponse
from apps.products.filters import ProductFilter
from apps.products.models import Product
from apps.products.serializers import ProductListSerializer
from apps.products.services import ProductSearchService
from apps.recommendations.cache import cached_list
from apps.recommendations.models import SearchLog
from apps.recommendations.services import SearchLogService


# ---------------------------------------------------------------------------
# Pagination + sort helpers
# ---------------------------------------------------------------------------
class SearchPagination(StandardResultsPagination):
    """At most the longest page the shop offers."""

    max_page_size = 48


def _parse_limit(request: Request, default: int, maximum: int) -> int:
    try:
        limit = int(request.query_params.get("limit") or default)
    except ValueError:
        return default
    return max(1, min(limit, maximum))


# ---------------------------------------------------------------------------
# /api/v1/search/
# ---------------------------------------------------------------------------
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def search_products(request: Request) -> Response:
    """Full-text product search with the filters of ``/products/``.

    When nothing matches, a corrected spelling is tried. ``meta`` then holds
    it as ``corrected_query``.
    """
    q = query_text(request, "q")
    params = request.query_params.copy()
    params["search"] = q
    # Names this endpoint had for them before it shared the filters.
    if params.get("discount"):
        params["on_sale"] = params["discount"]
    params["ordering"] = _OLD_ORDERINGS.get(params.get("ordering"), params.get("ordering") or "")

    products, corrected = _search(params), None
    if q and not products.exists():
        params["search"] = ProductSearchService.correct(q) or ""
        if params["search"] and (similar := _search(params)).exists():
            products, corrected = similar, params["search"]

    paginator = SearchPagination()
    page = paginator.paginate_queryset(products, request, view=None)
    serialized = ProductListSerializer(page, many=True, context={"request": request}).data
    response = paginator.get_paginated_response(serialized)

    # Logged as typed, so the zero-result report shows what people look for.
    found = 0 if corrected else response.data["meta"]["pagination"]["total_items"]
    user = request.user if request.user.is_authenticated else None
    SearchLogService.record_async(
        query=q, results_count=found, user_id=getattr(user, "id", None),
    )
    response.data["meta"].update(query=q, corrected_query=corrected)
    return response


_OLD_ORDERINGS = {
    "newest": "-created_at", "rating": "-avg_rating", "popularity": "-popularity",
}


def _search(params):
    filterset = ProductFilter(params, queryset=Product.objects.public().for_cards())
    if not filterset.is_valid():
        raise ValidationError(filterset.errors)
    return filterset.qs


# ---------------------------------------------------------------------------
# /api/v1/search/suggestions/
# ---------------------------------------------------------------------------
SUGGEST_CACHE_TTL = 60  # short, because it holds prices
SUGGEST_PRODUCT_LIMIT = 5
SUGGEST_CATEGORY_LIMIT = 3


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def search_suggestions(request: Request) -> Response:
    """What the search field shows while somebody types."""
    q = SearchLogService.normalize(query_text(request, "q"))
    if len(q) < 2:
        return APIResponse(
            data={"products": [], "categories": []},
            meta={"query": q},
        )

    # Hashed, because cache keys can't hold spaces or arbitrary length.
    cache_key = "search:suggest:" + hashlib.sha256(q.encode()).hexdigest()
    data = cache.get(cache_key)
    if data is None:
        data = _suggest(q)
        if not any(data.values()) and (corrected := ProductSearchService.correct(q)):
            data = _suggest(corrected)
        cache.set(cache_key, data, timeout=SUGGEST_CACHE_TTL)
    return APIResponse(
        data=data,
        meta={"query": q, "count": len(data["products"]) + len(data["categories"])},
    )


def _suggest(q: str) -> dict:
    """Products that have every word of ``q`` in their name, brand or category."""
    named = Q()
    for word in q.split()[:8]:
        named &= (
            Q(name__icontains=word)
            | Q(brand__name__icontains=word)
            | Q(category__name__icontains=word)
        )
    products = (
        Product.objects.public().for_cards()
        .filter(named)
        .annotate(_in_name=Case(When(name__icontains=q, then=1), default=0))
        .order_by("-_in_name", "-total_sold", "name")[:SUGGEST_PRODUCT_LIMIT]
    )
    categories = (
        Category.objects.filter(name__icontains=q)
        .order_by("name")
        .values("id", "name", "slug")[:SUGGEST_CATEGORY_LIMIT]
    )
    return {
        "products": [
            {
                "id": product.id,
                "name": product.name,
                "slug": product.slug,
                "category": product.category.slug,
                "price": str(product.effective_price),
                "image": image.url if (image := product.primary_image_file) else None,
            }
            for product in products
        ],
        "categories": list(categories),
    }


# ---------------------------------------------------------------------------
# /api/v1/search/trending/
# ---------------------------------------------------------------------------
TRENDING_LIMIT = 10
TRENDING_WINDOW_DAYS = 7
TRENDING_CACHE_TTL = 60 * 60  # 1 hour per spec §11.1


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def search_trending(request: Request) -> Response:
    """Top ``TRENDING_LIMIT`` most-frequent non-zero queries in the last 7 days."""
    cache_key = "search:trending:queries"
    cached = cache.get(cache_key)
    if cached is not None:
        rows = cached
    else:
        cutoff = timezone.now() - timedelta(days=TRENDING_WINDOW_DAYS)
        agg = (
            SearchLog.objects
            .filter(timestamp__gte=cutoff, results_count__gt=0)
            .values("query")
            .annotate(c=Count("id"))
            .order_by("-c", "query")[: TRENDING_LIMIT]
        )
        rows = [{"query": r["query"], "count": r["c"]} for r in agg]
        cache.set(cache_key, rows, timeout=TRENDING_CACHE_TTL)

    return APIResponse(
        data={"results": rows},
        meta={"window_days": TRENDING_WINDOW_DAYS, "limit": TRENDING_LIMIT},
    )


# ---------------------------------------------------------------------------
# /api/v1/search/trending-products/  (public)
# ---------------------------------------------------------------------------
TRENDING_PRODUCTS_DEFAULT = 8
TRENDING_PRODUCTS_MAX = 20
TRENDING_PRODUCTS_CACHE_TTL = 60 * 5  # 5 minutes — cheap to recompute


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def search_trending_products(request: Request) -> Response:
    """Public product suggestions for the no-results empty state.

    Spec §11.1 frontend: "No-results empty state: search icon, 'No results
    for ...', suggested categories or trending products below". Returns
    up to 8 active, in-stock products ordered by ``total_sold`` then
    ``average_rating`` so the row feels curated rather than random.
    """
    limit = _parse_limit(request, TRENDING_PRODUCTS_DEFAULT, TRENDING_PRODUCTS_MAX)
    # Only the ids are cached: the cards hold prices, and image links that
    # depend on the host that was asked.
    ids = cached_list(
        "search:trending:products",
        TRENDING_PRODUCTS_CACHE_TTL,
        lambda: list(
            Product.objects.public()
            .filter(stock_quantity__gt=0)
            .order_by("-total_sold", "-average_rating", "-created_at")
            .values_list("id", flat=True)[:TRENDING_PRODUCTS_MAX]
        ),
    )[:limit]
    products = {
        str(p.pk): p for p in Product.objects.public().for_cards().filter(pk__in=ids)
    }
    return APIResponse(
        data={
            "results": ProductListSerializer(
                [products[pid] for pid in ids if pid in products],
                many=True,
                context={"request": request},
            ).data,
        },
        meta={"limit": limit},
    )


# ---------------------------------------------------------------------------
# /api/v1/search/zero-result/  (staff)
# ---------------------------------------------------------------------------
ZERO_RESULT_WINDOW_DAYS = 30
ZERO_RESULT_PAGE_SIZE = 50


@api_view(["GET"])
@permission_classes([permissions.IsAdminUser])
def zero_result_queries(request: Request) -> Response:
    """Staff-only: list queries that returned zero results in the last 30 days."""
    cutoff = timezone.now() - timedelta(days=ZERO_RESULT_WINDOW_DAYS)
    limit = _parse_limit(request, ZERO_RESULT_PAGE_SIZE, 200)

    rows = (
        SearchLog.objects
        .filter(timestamp__gte=cutoff, results_count=0)
        .values("query")
        .annotate(c=Count("id"))
        .order_by("-c", "query")[:limit]
    )
    results = [{"query": r["query"], "count": r["c"]} for r in rows]
    return APIResponse(
        data={"results": results},
        meta={
            "window_days": ZERO_RESULT_WINDOW_DAYS,
            "limit": limit,
        },
    )


# ---------------------------------------------------------------------------
# /api/v1/analytics/search/  (staff)
# ---------------------------------------------------------------------------
ANALYTICS_DEFAULT_DAYS = 30
ANALYTICS_MAX_DAYS = 365
ANALYTICS_CACHE_TTL = 5 * 60  # 5 min — staff-only, low-traffic


@api_view(["GET"])
@permission_classes([permissions.IsAdminUser])
def search_analytics(request: Request) -> Response:
    """Staff-only: aggregate search metrics (Module 11 §11.3)."""
    days_raw = request.query_params.get("days") or ANALYTICS_DEFAULT_DAYS
    try:
        days = max(1, min(int(days_raw), ANALYTICS_MAX_DAYS))
    except (TypeError, ValueError):
        days = ANALYTICS_DEFAULT_DAYS
    cutoff = timezone.now() - timedelta(days=days)

    cache_key = f"search:analytics:{days}"
    cached = cache.get(cache_key)
    if cached is not None:
        return APIResponse(data=cached, meta={"days": days, "cached": True})

    base = SearchLog.objects.filter(timestamp__gte=cutoff)
    total_searches = base.count()
    zero_result = base.filter(results_count=0).count()
    unique_users = base.exclude(user__isnull=True).values("user_id").distinct().count()
    unique_queries = base.values("query").distinct().count()

    top_qs = (
        base.filter(results_count__gt=0)
        .values("query")
        .annotate(c=Count("id"))
        .order_by("-c")[:10]
    )
    top_queries = [{"query": r["query"], "count": r["c"]} for r in top_qs]

    from django.db.models.functions import TruncDate
    daily = (
        base.annotate(day=TruncDate("timestamp"))
        .values("day")
        .annotate(c=Count("id"))
        .order_by("day")
    )
    daily_series = [{"date": r["day"].isoformat(), "count": r["c"]} for r in daily]

    payload = {
        "window_days": days,
        "total_searches": total_searches,
        "zero_result_searches": zero_result,
        "zero_result_rate": (
            round(zero_result / total_searches, 4) if total_searches else 0.0
        ),
        "unique_users": unique_users,
        "unique_queries": unique_queries,
        "top_queries": top_queries,
        "daily": daily_series,
    }
    cache.set(cache_key, payload, timeout=ANALYTICS_CACHE_TTL)
    return APIResponse(data=payload, meta={"days": days, "cached": False})
