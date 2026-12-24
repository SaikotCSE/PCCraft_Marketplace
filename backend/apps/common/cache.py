"""Redis cache backend that survives a Redis outage.

Django's stock backend raises when the server is unreachable. DRF reads the
throttle history from the cache on every request, so that would turn a
Redis outage into a 500 on every endpoint. Here an unreachable server
behaves like an empty cache and is logged instead.
"""
from __future__ import annotations

import logging

from django.core.cache.backends.redis import RedisCache
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError

logger = logging.getLogger(__name__)

_OUTAGE = (RedisConnectionError, RedisTimeoutError)


class ResilientRedisCache(RedisCache):
    """``RedisCache`` that degrades to a cache miss when Redis is down."""

    def _guard(self, operation: str, fallback, func, *args, **kwargs):
        try:
            return func(*args, **kwargs)
        except _OUTAGE as exc:
            logger.warning("cache.%s skipped, Redis is unreachable: %s", operation, exc)
            return fallback

    def add(self, *args, **kwargs):
        return self._guard("add", True, super().add, *args, **kwargs)

    def get(self, key, default=None, version=None):
        return self._guard("get", default, super().get, key, default, version)

    def set(self, *args, **kwargs):
        return self._guard("set", None, super().set, *args, **kwargs)

    def touch(self, *args, **kwargs):
        return self._guard("touch", False, super().touch, *args, **kwargs)

    def delete(self, *args, **kwargs):
        return self._guard("delete", False, super().delete, *args, **kwargs)

    def get_many(self, *args, **kwargs):
        return self._guard("get_many", {}, super().get_many, *args, **kwargs)

    def set_many(self, data, *args, **kwargs):
        return self._guard("set_many", list(data), super().set_many, data, *args, **kwargs)

    def delete_many(self, *args, **kwargs):
        return self._guard("delete_many", None, super().delete_many, *args, **kwargs)

    def has_key(self, *args, **kwargs):
        return self._guard("has_key", False, super().has_key, *args, **kwargs)
