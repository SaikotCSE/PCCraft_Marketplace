"""Domain services for the recommendations app (Module 7).

Single public entry point today: ``ProductViewService.track_view``.
Dedupes consecutive views of the same product from the same
viewer (user or anonymous session) within a 30-minute window by
updating the latest ``ProductView.viewed_at`` instead of inserting a
new row -- per spec §7.2 ("30 minutes dedup window").
"""
from __future__ import annotations

import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import CustomUser
from apps.common.jobs import enqueue
from apps.products.models import Product
from apps.recommendations.cache import invalidate
from apps.recommendations.models import ProductView, SearchLog

logger = logging.getLogger(__name__)


class ProductViewService:
    """Records product-view events and busts the affected caches."""

    DEDUP_WINDOW = timedelta(minutes=30)

    @classmethod
    @transaction.atomic
    def track_view(
        cls,
        *,
        product: Product,
        user: CustomUser | None = None,
        session_key: str = "",
    ) -> ProductView | None:
        """Persist a view event, deduping within a 30-minute window.

        Returns the existing row on a dedup hit, otherwise a new row. A
        visitor with neither an account nor a session key can't be told apart
        from any other, so that view isn't recorded and ``None`` comes back.
        """
        session_key = session_key[:64]
        if user is None and not session_key:
            return None
        viewer = {"user": user} if user else {"user": None, "session_key": session_key}
        recent = (
            ProductView.objects
            .filter(
                product=product,
                viewed_at__gte=timezone.now() - cls.DEDUP_WINDOW,
                **viewer,
            )
            .order_by("-viewed_at")
            .first()
        )
        if recent is not None:
            recent.viewed_at = timezone.now()
            recent.save(update_fields=["viewed_at", "updated_at"])
            return recent

        row = ProductView.objects.create(user=user, product=product, session_key=session_key)
        # Only this viewer's own feed: dropping the shared rankings on every
        # page view would leave nothing to cache. Beat refreshes those.
        if user is not None:
            invalidate(f"rec:personal:{user.pk}")
        return row


# ====================================================================
# SearchLogService — Module 11 search analytics
# ====================================================================
class SearchLogService:
    """Persists search queries for analytics (Module 11 §11.1).

    Three entry points:

    * :meth:`normalize` — strip + lower-case + collapse whitespace;
      applies project-wide to anything that touches the search box.
    * :meth:`record_async` — fire-and-forget Celery dispatch so the
      search view never waits on the DB write.
    * :meth:`record` — synchronous writer used by tests + the Celery
      task itself.
    """

    MIN_QUERY_LEN = 3
    MAX_QUERY_LEN = 255  # SearchLog.query

    @classmethod
    def normalize(cls, raw: str | None) -> str:
        """Trim, lower-case and collapse spaces, for analytics and cache keys."""
        return " ".join((raw or "").lower().split())[:cls.MAX_QUERY_LEN]

    @classmethod
    def record(cls, *, query: str, results_count: int, user_id=None) -> bool:
        """Store one search. Returns ``False`` for queries too short to matter."""
        query = cls.normalize(query)
        if len(query) < cls.MIN_QUERY_LEN:
            return False
        SearchLog.objects.create(
            query=query,
            results_count=results_count,
            user=CustomUser.objects.filter(pk=user_id).first() if user_id else None,
        )
        return True

    @classmethod
    def record_async(cls, *, query: str, results_count: int, user_id=None) -> None:
        """Queue :meth:`record`, so a search never waits for its own log."""
        from apps.recommendations.tasks import log_search_event

        if len(cls.normalize(query)) >= cls.MIN_QUERY_LEN:
            enqueue(
                log_search_event,
                query=query,
                results_count=results_count,
                user_id=str(user_id) if user_id else None,
            )
