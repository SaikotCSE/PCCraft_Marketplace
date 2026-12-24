"""Recently-viewed strategy (Module 7).

Reads from the ``ProductView`` table directly -- no Redis cache, per
the spec ("served from DB directly"). Dedup keeps the latest entry per
product_id; the list is ordered by ``viewed_at DESC`` (most recent
first).
"""
from __future__ import annotations

import logging

from django.db.models import Max

from apps.recommendations.engine import RecommendationStrategy
from apps.recommendations.models import ProductView

logger = logging.getLogger(__name__)


class RecentlyViewedStrategy(RecommendationStrategy):
    """The viewer's most-recent products, deduped by product_id."""

    def get_recommendations(self, context: dict, limit: int) -> list[str]:
        user_id = context.get("user_id")
        session_key = context.get("session_key")
        if limit <= 0 or not (user_id or session_key):
            return []
        try:
            viewer = {"user_id": user_id} if user_id else {"session_key": session_key}
            return [
                str(pid)
                for pid in ProductView.objects
                .filter(**viewer)
                .order_by()
                .values("product_id")
                .annotate(last_viewed=Max("viewed_at"))
                .order_by("-last_viewed")
                .values_list("product_id", flat=True)[:limit]
            ]
        except Exception:  # noqa: BLE001 -- spec: never raise
            logger.exception("RecentlyViewedStrategy failed")
            return []
