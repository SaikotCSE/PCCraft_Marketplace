"""The refresh token as a cookie, for browsers.

A script that gets into a page can read whatever the page can. So the token
that keeps somebody signed in for a week is not among it: browsers hold it in
an ``HttpOnly`` cookie that goes to the auth endpoints and nowhere else.
Other API clients take ``refresh`` from the body and send it back in the body.

The endpoints that set or read the cookie accept JSON only. A form on another
site can't send JSON, so it can't sign a visitor in or out.
"""
from __future__ import annotations

from django.conf import settings
from django.http import HttpRequest, HttpResponse

NAME = "pccraft_refresh"
PATH = "/api/v1/auth/"


def read(request: HttpRequest) -> str | None:
    return request.COOKIES.get(NAME)


def write(response: HttpResponse, token: str) -> None:
    response.set_cookie(
        NAME,
        token,
        max_age=settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"],
        path=PATH,
        secure=settings.SESSION_COOKIE_SECURE,
        httponly=True,
        samesite=settings.REFRESH_COOKIE_SAMESITE,
    )


def clear(response: HttpResponse) -> None:
    response.delete_cookie(NAME, path=PATH, samesite=settings.REFRESH_COOKIE_SAMESITE)
