"""Co-occurrence (Frequently-Bought-Together) strategy (Module 7).

Composite FBT source with a 3-tier fallback chain so the carousel is
*never* empty on a populated catalog:

1. **Manual FBT rules** (``FrequentlyBoughtTogetherRule`` rows) --
   curated pairings an admin or vendor has registered for this seed
   product. Best first by ``-weight``.
2. **Order co-occurrence** -- orders that contain the seed product
   in shipped-or-later states, counting which other products appear
   in the same order. Restricted to non-cancelled statuses so
   abandoned carts don't pollute the ranking.
3. **Category-top-sellers** -- best-selling *other* products in the
   same category as the seed product, ordered by ``-total_sold``,
   ``-average_rating``, ``-created_at``. The last-resort filler that
   guarantees the carousel always has something to show.

The whole result is cached at ``rec:co_occur:{product_id}`` for 12
hours. Stops at the first tier that yields ``limit`` items so the
manual rules win when present (they're the highest-signal source),
but tiers can contribute partially and be topped up by the next one.
"""
from __future__ import annotations

import logging

from django.db.models import Count

from apps.orders.models import OrderItem, OrderStatus
from apps.products.models import Product, ProductStatus
from apps.recommendations.cache import cached_list
from apps.recommendations.engine import RecommendationStrategy
from apps.recommendations.models import FrequentlyBoughtTogetherRule

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 12 * 60 * 60  # 12 hours per spec §7.1

# Statuses the spec explicitly allows for the co-purchase signal.
_INCLUDED_ORDER_STATUSES = (
    OrderStatus.DELIVERED,
    OrderStatus.SHIPPED,
    OrderStatus.OUT_FOR_DELIVERY,
)


def _co_occurrence_ids(product_id, limit: int) -> list:
    """Pure order-history FBT signal; may return fewer than ``limit``."""
    try:
        if OrderItem is None:
            return []
        order_ids = list(
            OrderItem.objects
            .filter(
                product_id=product_id,
                order__is_active=True,
                order__status__in=list(_INCLUDED_ORDER_STATUSES),
                is_active=True,
            )
            .values_list("order_id", flat=True)
            .distinct()
        )
        if not order_ids:
            return []
        co = (
            OrderItem.objects
            .filter(
                order_id__in=order_ids,
                is_active=True,
                product__isnull=False,
            )
            .exclude(product_id=product_id)
            .values("product_id")
            .annotate(c=Count("id"))
            .order_by("-c")[:limit]
        )
        return [row["product_id"] for row in co]
    except Exception:  # noqa: BLE001 -- spec: never raise
        logger.exception("CoOccurrence inner failed product_id=%s", product_id)
        return []


def _category_top_seller_ids(product_id, limit: int) -> list:
    """Best-sellers in the same category as ``product_id`` (other than it)."""
    try:
        seed = (
            Product.objects
            .filter(is_active=True, status=ProductStatus.ACTIVE, pk=product_id)
            .only("id", "category_id")
            .first()
        )
        if seed is None or seed.category_id is None:
            return []
        return list(
            Product.objects
            .filter(
                is_active=True,
                status=ProductStatus.ACTIVE,
                category_id=seed.category_id,
                stock_quantity__gt=0,
            )
            .exclude(pk=seed.pk)
            .order_by("-total_sold", "-average_rating", "-created_at")
            .values_list("id", flat=True)[:limit]
        )
    except Exception:  # noqa: BLE001 -- spec: never raise
        logger.exception(
            "Category-top-sellers inner failed product_id=%s", product_id,
        )
        return []


def _manual_rule_ids(product_id, limit: int) -> list:
    """Curated FBT pairings from the ``FrequentlyBoughtTogetherRule`` table."""
    try:
        return list(
            FrequentlyBoughtTogetherRule.objects
            .filter(
                primary_id=product_id,
                is_active=True,
                related__is_active=True,
                related__status=ProductStatus.ACTIVE,
            )
            .order_by("-weight", "id")
            .values_list("related_id", flat=True)[:limit]
        )
    except Exception:  # noqa: BLE001 -- spec: never raise
        logger.exception("Manual FBT rules lookup failed product_id=%s", product_id)
        return []


class CoOccurrenceStrategy(RecommendationStrategy):
    """Frequently-bought-together via rules → co-occurrence → category-top-sellers."""

    def get_recommendations(self, context: dict, limit: int) -> list:
        if limit <= 0:
            return []
        product_id = context.get("product_id")
        if not product_id:
            return []

        cache_key = f"rec:co_occur:{product_id}"

        def _compute() -> list:
            # Tier 1: manual FBT rules.
            seen: list = []
            seen_ids: set = set()

            def _take(ids):
                for pid in ids:
                    if pid in seen_ids:
                        continue
                    seen_ids.add(pid)
                    seen.append(pid)
                    if len(seen) >= limit:
                        break

            _take(_manual_rule_ids(product_id, limit))
            if len(seen) >= limit:
                return seen[:limit]

            # Tier 2: order co-occurrence.
            _take(_co_occurrence_ids(product_id, limit))
            if len(seen) >= limit:
                return seen[:limit]

            # Tier 3: category top sellers (always populated on a healthy DB).
            _take(_category_top_seller_ids(product_id, limit))
            return seen[:limit]

        return cached_list(cache_key, CACHE_TTL_SECONDS, _compute)
