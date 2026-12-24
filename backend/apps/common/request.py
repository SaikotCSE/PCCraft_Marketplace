"""Helpers for reading values out of a request."""
from __future__ import annotations

import ipaddress
import uuid
from datetime import date

from django.utils.dateparse import parse_date
from rest_framework.exceptions import ValidationError
from rest_framework.settings import api_settings


def client_ip(request) -> str | None:
    """Return the caller's IP address, or ``None`` if there is no valid one.

    ``X-Forwarded-For`` is only believed for the number of proxies we run
    ourselves (``NUM_PROXIES``); everything left of that is client input.
    """
    if request is None:
        return None
    candidate = request.META.get("REMOTE_ADDR") or ""
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR") or ""
    proxies = api_settings.NUM_PROXIES or 0
    if proxies > 0 and forwarded:
        hops = forwarded.split(",")
        candidate = hops[-min(proxies, len(hops))]
    try:
        return str(ipaddress.ip_address(candidate.strip()))
    except ValueError:
        return None


def _raw(request, name: str) -> str:
    return (request.query_params.get(name) or "").strip()


def query_uuid(request, name: str) -> str | None:
    """Read an optional UUID query parameter; 400 when it is malformed."""
    raw = _raw(request, name)
    if not raw:
        return None
    try:
        return str(uuid.UUID(raw))
    except ValueError as exc:
        raise ValidationError({name: ["Must be a valid UUID."]}) from exc


def query_int(request, name: str) -> int | None:
    """Read an optional integer query parameter; 400 when it is malformed."""
    raw = _raw(request, name)
    if not raw:
        return None
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValidationError({name: ["Must be a whole number."]}) from exc
    if abs(value) > 2**31 - 1:
        raise ValidationError({name: ["Is out of range."]})
    return value


def query_date(request, name: str) -> date | None:
    """Read an optional ``YYYY-MM-DD`` query parameter; 400 when malformed."""
    raw = _raw(request, name)
    if not raw:
        return None
    try:
        value = parse_date(raw)
    except ValueError:
        value = None
    if value is None:
        raise ValidationError({name: ["Must be a date in YYYY-MM-DD format."]})
    return value


def query_text(request, name: str) -> str:
    """Read a search box's text. PostgreSQL can't store NUL characters."""
    return _raw(request, name).replace("\x00", "").strip()


def query_bool(request, name: str) -> bool | None:
    """Read an optional true/false query parameter; 400 when it is malformed."""
    raw = _raw(request, name).lower()
    if not raw:
        return None
    if raw in ("true", "1", "yes"):
        return True
    if raw in ("false", "0", "no"):
        return False
    raise ValidationError({name: ["Must be true or false."]})
