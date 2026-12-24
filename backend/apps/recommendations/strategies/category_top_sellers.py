"""Best sellers that go with a product (last tier of "bought together").

New products have no curated pairings and no shared orders yet. Rather than
showing rivals from the same category, which "similar products" already does,
this offers the best-selling parts from the categories that go with it and
leaves out those that wouldn't fit.

A category that isn't listed in ``GOES_WITH`` gets no suggestions, and the
website then hides the row.

Not cached here: the only caller caches the whole ranking.
"""
from __future__ import annotations

import logging
from itertools import chain, zip_longest

from apps.compatibility.services import STATUS_ERROR, CompatibilityService
from apps.products.models import Product
from apps.recommendations.engine import RecommendationStrategy

logger = logging.getLogger(__name__)

# Category slug -> what people need or like to have with it, first things first.
GOES_WITH = {
    "cpu": ("motherboard", "cpu-cooler", "ram"),
    "motherboard": ("cpu", "ram", "ssd"),
    "ram": ("motherboard", "cpu", "ssd"),
    "gpu": ("power-supply", "monitor", "pc-case"),
    "ssd": ("motherboard", "ram", "hdd"),
    "hdd": ("ssd", "pc-case", "power-supply"),
    "power-supply": ("pc-case", "gpu", "ups"),
    "pc-case": ("power-supply", "cpu-cooler", "motherboard"),
    "cpu-cooler": ("cpu", "pc-case", "motherboard"),
    "monitor": ("keyboard", "mouse", "webcam"),
    "keyboard": ("mouse", "headset", "monitor"),
    "mouse": ("keyboard", "headset", "monitor"),
    "headset": ("webcam", "keyboard", "mouse"),
    "webcam": ("headset", "monitor", "keyboard"),
    "laptop": ("mouse", "headset", "accessories"),
    "accessories": ("keyboard", "mouse", "headset"),
    "ups": ("power-supply", "networking", "monitor"),
    "networking": ("ups", "accessories", "laptop"),
}
# Best sellers looked at in each category; some of them may not fit.
CANDIDATES = 12


class CategoryTopSellersStrategy(RecommendationStrategy):
    """Best sellers from the categories that go with the seed product."""

    def get_recommendations(self, context: dict, limit: int) -> list:
        product_id = context.get("product_id")
        if limit <= 0 or not product_id:
            return []
        try:
            seed = (
                Product.objects.public()
                .filter(pk=product_id)
                .select_related("category__parent")
                .first()
            )
            if seed is None:
                return []
            parent = seed.category.parent
            companions = GOES_WITH.get(seed.category.slug) or GOES_WITH.get(
                parent.slug if parent else "", (),
            )
            lists = [self._fitting(slug, seed) for slug in companions]
            # The best of every category first, then the runners-up.
            mixed = chain.from_iterable(zip_longest(*lists))
            return [pk for pk in mixed if pk is not None][:limit]
        except Exception:  # noqa: BLE001 -- spec: never raise
            logger.exception(
                "CategoryTopSellersStrategy failed product_id=%s", product_id,
            )
            return []

    @staticmethod
    def _fitting(category_slug: str, seed: Product) -> list:
        products = list(
            Product.objects.public()
            .filter(category__slug=category_slug, stock_quantity__gt=0)
            .exclude(pk=seed.pk)
            .select_related("category__parent")
            .order_by("-total_sold", "-average_rating", "-created_at")[:CANDIDATES]
        )
        slots = CompatibilityService.slots_for(seed.category)
        verdicts = CompatibilityService.check_fit(products, {slots[0]: seed}) if slots else {}
        return [
            product.pk for product in products
            if product.pk not in verdicts or verdicts[product.pk].status != STATUS_ERROR
        ]
