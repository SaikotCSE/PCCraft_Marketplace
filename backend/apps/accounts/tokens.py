"""Refresh tokens that survive a lost reply."""
from __future__ import annotations

from django.core.cache import cache
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import RefreshToken

GRACE_SECONDS = 30


class RotatingRefreshToken(RefreshToken):
    """A refresh token that works once, or again right after that.

    When the reply with the new token gets lost, because the page was left or
    the connection dropped, the browser asks again with the old one. That must
    not sign anybody out. The old token is refused as soon as its successor
    is, so nobody gets back in after signing out or changing the password.
    """

    def check_blacklist(self) -> None:
        try:
            super().check_blacklist()
        except TokenError:
            successor = cache.get(self._key)
            if not successor or BlacklistedToken.objects.filter(token__jti=successor).exists():
                raise

    def remember_successor(self, token: str) -> None:
        cache.set(self._key, RefreshToken(token, verify=False)["jti"], GRACE_SECONDS)

    @property
    def _key(self) -> str:
        return f"refresh-successor:{self['jti']}"
