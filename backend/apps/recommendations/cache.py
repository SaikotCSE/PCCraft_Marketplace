"""Shared cache helper for the recommendations app.

Strategies cache their ranking (product ids, best first) under well-known
keys with TTLs from the spec (Module 7 §7.1). Rankings are always computed
to ``MAX_ITEMS`` and cut to size afterwards, so callers that ask for
different limits can share one entry. When Redis is down, the project's
cache backend misses every read and rankings are computed live.
"""
from __future__ import annotations

from collections.abc import Callable

from django.core.cache import cache

MAX_ITEMS = 50
EMPTY_TTL_SECONDS = 5 * 60


def cached_list(
    key: str,
    ttl: int,
    producer: Callable[[], list],
) -> list[str]:
    """Return the ids cached at ``key``, computing and storing them if needed.

    Ids come back as strings whether or not they were cached. An empty
    ranking is kept only briefly: it usually means there is no data *yet*.
    """
    ids = cache.get(key)
    if ids is None:
        ids = [str(pid) for pid in producer()[:MAX_ITEMS]]
        cache.set(key, ids, timeout=ttl if ids else min(ttl, EMPTY_TTL_SECONDS))
    return ids


def invalidate(key: str) -> None:
    cache.delete(key)
