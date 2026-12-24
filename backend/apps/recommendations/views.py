"""HTTP API for the recommendations app (Module 7 spec §7.3).

Five GET endpoints + one POST action (on the products router)::

    GET  /api/v1/recommendations/trending/
    GET  /api/v1/recommendations/personalized/        (auth required)
    GET  /api/v1/recommendations/recently-viewed/
    GET  /api/v1/recommendations/<slug>/similar/
    GET  /api/v1/recommendations/<slug>/frequently-bought-together/
    POST /api/v1/products/<slug>/track-view/         (auth optional)

Every endpoint returns ``{ "count": int, "results": [serialized ...] }``
inside the standard API envelope so the React carousel can hydrate its
state from a single fetch.
"""
from __future__ import annotations

import logging
import uuid
from collections.abc import Iterable
from typing import Any

from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound
from rest_framework.request import Request

from apps.categories.models import Category
from apps.common.response import api_response
from apps.products.models import Product
from apps.products.serializers import ProductListSerializer
from apps.recommendations.services import ProductViewService
from apps.recommendations.strategies import (
    ContentBasedStrategy,
    CoOccurrenceStrategy,
    PersonalizedStrategy,
    RecentlyViewedStrategy,
    TrendingStrategy,
)

logger = logging.getLogger(__name__)

DEFAULT_LIMIT = 12
MAX_LIMIT = 50


# ---------------------------------------------------------------------------
# Hydration helper
# ---------------------------------------------------------------------------
def _respond(request: Request, source: str, product_ids: Iterable[Any]):
    """Turn ranked ids into product cards, dropping what is no longer on sale."""
    ids = [str(pid) for pid in product_ids]
    products = {
        str(p.pk): p for p in Product.objects.public().for_cards().filter(pk__in=ids)
    }
    results = ProductListSerializer(
        [products[pid] for pid in ids if pid in products],
        many=True,
        context={"request": request},
    ).data
    return api_response(data={"count": len(results), "source": source, "results": results})


def _limit_from_request(request: Request, default: int = DEFAULT_LIMIT) -> int:
    """Clamp the ``?limit=`` query param to ``[1, MAX_LIMIT]``.

    Invalid values silently fall back to ``default`` so a malformed
    client never breaks the carousel render.
    """
    raw = request.query_params.get("limit")
    try:
        n = int(raw) if raw is not None else default
    except (TypeError, ValueError):
        return default
    return max(1, min(n, MAX_LIMIT))


# ---------------------------------------------------------------------------
# Trending
# ---------------------------------------------------------------------------
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def trending(request: Request):
    """Global trending feed (category filter optional via ?category=<slug-or-id>).

    The frontend only knows the category slug (from ``/categories/:slug``),
    so we resolve the slug to the UUID primary key before passing it to the
    strategy. A raw UUID is also accepted for forward compatibility.
    """
    limit = _limit_from_request(request)
    cat_raw = request.query_params.get("category")
    category_id: str | None = None
    if cat_raw:
        try:
            lookup = Q(pk=uuid.UUID(cat_raw))
        except ValueError:
            lookup = Q(slug=cat_raw)
        category = Category.objects.filter(lookup).only("id").first()
        if category is None:
            raise NotFound("Category not found.")
        category_id = str(category.pk)
    ids = TrendingStrategy().get_recommendations(
        context={"category_id": category_id},
        limit=limit,
    )
    return _respond(request, "trending", ids)


# ---------------------------------------------------------------------------
# Personalized
# ---------------------------------------------------------------------------
@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def personalized(request: Request):
    """The logged-in viewer's personalized feed."""
    limit = _limit_from_request(request)
    ids = PersonalizedStrategy().get_recommendations(
        context={"user_id": request.user.id},
        limit=limit,
    )
    return _respond(request, "personalized", ids)


# ---------------------------------------------------------------------------
# Recently viewed
# ---------------------------------------------------------------------------
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def recently_viewed(request: Request):
    """The viewer's most-recent products (user or anonymous session)."""
    limit = _limit_from_request(request)
    context: dict[str, Any] = {}
    if request.user.is_authenticated:
        context["user_id"] = request.user.id
    else:
        # Frontend sends an X-Session-Key header on every request.
        context["session_key"] = (
            request.headers.get("X-Session-Key", "") or ""
        )
    ids = RecentlyViewedStrategy().get_recommendations(
        context=context,
        limit=limit,
    )
    return _respond(request, "recently-viewed", ids)


# ---------------------------------------------------------------------------
# Similar (content-based)
# ---------------------------------------------------------------------------
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def similar_products(request: Request, slug: str):
    """Content-based recommendations for the given product slug."""
    limit = _limit_from_request(request)
    product = get_object_or_404(Product.objects.public(), slug=slug)
    ids = ContentBasedStrategy().get_recommendations(
        context={"product_id": product.id},
        limit=limit,
    )
    return _respond(request, "similar", ids)


# ---------------------------------------------------------------------------
# Frequently-bought-together (co-occurrence)
# ---------------------------------------------------------------------------
@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def frequently_bought_together(request: Request, slug: str):
    """Frequently-Bought-Together for the given product slug.

    The :class:`CoOccurrenceStrategy` itself implements the 3-tier
    fallback (manual rules → order co-occurrence → best sellers that
    go with the product) so this endpoint just relays the ranked IDs.

    ``source`` is reported as ``"frequently-bought-together"`` for
    backward compatibility with the React client; the breakdown of
    which tier contributed which IDs is intentionally not surfaced
    to the API -- it's an internal optimisation detail.
    """
    limit = _limit_from_request(request)
    product = get_object_or_404(Product.objects.public(), slug=slug)
    ids = CoOccurrenceStrategy().get_recommendations(
        context={"product_id": product.id},
        limit=limit,
    )
    return _respond(request, "frequently-bought-together", ids)


# ---------------------------------------------------------------------------
# Track-view action (POST) -- mounted on the products router, kept here
# so the recommendations app owns the implementation. The router action
# lives in ``apps/products/views.py`` and forwards to ``track_view``.
# ---------------------------------------------------------------------------
def track_view_for_product(
    request: Request,
    *,
    slug: str,
    session_key: str = "",
):
    """Persist a ProductView for the given product slug.

    Returns ``202 Accepted`` since this is fire-and-forget telemetry --
    the client does not need to wait for a payload beyond an ack.
    """
    product = get_object_or_404(Product.objects.public(), slug=slug)
    user = request.user if request.user.is_authenticated else None
    session_key = session_key or request.headers.get("X-Session-Key", "")
    row = ProductViewService.track_view(
        product=product,
        user=user,
        session_key=session_key,
    )
    return api_response(
        data={
            "tracked": row is not None,
            "product": str(product.pk),
        },
        status=status.HTTP_202_ACCEPTED,
    )
