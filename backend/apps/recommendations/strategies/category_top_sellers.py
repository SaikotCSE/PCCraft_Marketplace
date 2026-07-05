"""Category-top-sellers fallback strategy (Module 7, FBT fallback chain).

The Frequently-Bought-Together carousel should never look empty on a
populated catalog. As the last fallback in the chain -- after manual
FBT rules and order co-occurrence have both failed to produce
results -- we surface the highest-selling *other* products in the
same category as the seed product.

Ranking: ``-total_sold`` then ``-average_rating`` then ``-created_at``
so newer well-rated items break ties ahead of stale bestsellers.

Result is NOT cached separately; the calling FBT view only reaches
this fallback once rules and co-occurrence are exhausted, and the
cost is one indexed query against ``Product`` so it's cheap.
"""
from __future__ import annotations

import logging

from apps.products.models import Product, ProductStatus
from apps.recommendations.engine import RecommendationStrategy

logger = logging.getLogger(__name__)


class CategoryTopSellersStrategy(RecommendationStrategy):
    """Last-resort FBT filler: best-sellers in the seed product's category."""

    def get_recommendations(self, context: dict, limit: int) -> list:
        if limit <= 0:
            return []
        product_id = context.get("product_id")
        if not product_id:
            return []
        try:
            seed = (
                Product.objects
                .filter(is_active=True, status=ProductStatus.ACTIVE, pk=product_id)
                .only("id", "category_id")
                .first()
            )
            if seed is None or seed.category_id is None:
                return []
            qs = (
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
            return list(qs)
        except Exception:  # noqa: BLE001 -- spec: never raise
            logger.exception(
                "CategoryTopSellersStrategy failed product_id=%s", product_id,
            )
            return []
