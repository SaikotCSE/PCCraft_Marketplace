"""Project-wide DRF exception handler.

Every DRF error is wrapped in the ``APIResponse`` envelope so the
frontend never has to special-case ``{"detail": ...}`` shapes.

Behaviour:
- ``ValidationError`` → ``error.code="validation_error"``,
  ``error.fields`` carries per-field messages.
- ``AuthenticationFailed`` → 401, ``code="unauthenticated"``.
- ``PermissionDenied`` → 403, ``code="permission_denied"``.
- ``NotFound`` → 404, ``code="not_found"``.
- Anything else → 500, ``code="server_error"`` (message safe for prod).

Django's own ``Http404``, ``PermissionDenied`` and ``ValidationError`` are
translated to their DRF counterparts first.
"""
from __future__ import annotations

import logging
from typing import Any

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.serializers import as_serializer_error
from rest_framework.settings import api_settings
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)

_GENERIC_VALIDATION_MESSAGE = "One or more fields failed validation."


def _to_drf(exc: Exception) -> Exception:
    """Map Django's built-in exceptions onto the DRF ones."""
    if isinstance(exc, Http404):
        return exceptions.NotFound()
    if isinstance(exc, DjangoPermissionDenied):
        return exceptions.PermissionDenied(str(exc) or None)
    if isinstance(exc, DjangoValidationError):
        return exceptions.ValidationError(as_serializer_error(exc))
    return exc


def _first_message(value: Any) -> str | None:
    """Return the first error string found in a nested error structure."""
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, (list, tuple)):
        for item in value:
            found = _first_message(item)
            if found:
                return found
        return None
    return str(value) if value else None


def _validation_block(payload: Any) -> dict[str, Any]:
    """Build the ``error`` block for a ``ValidationError``."""
    if not isinstance(payload, dict):
        # ``raise ValidationError("message")`` -- there is no field to blame.
        return {
            "code": "validation_error",
            "message": _first_message(payload) or _GENERIC_VALIDATION_MESSAGE,
            "fields": {},
            "detail": payload,
        }
    general = payload.get(api_settings.NON_FIELD_ERRORS_KEY)
    return {
        "code": "validation_error",
        "message": _first_message(general) or _GENERIC_VALIDATION_MESSAGE,
        "fields": payload,
        "detail": None,
    }


def _normalise(exc: Exception, payload: Any) -> dict[str, Any]:
    """Translate a DRF ``exc`` + ``payload`` into our ``error`` block."""
    if isinstance(exc, exceptions.ValidationError):
        return _validation_block(payload)
    if isinstance(exc, exceptions.AuthenticationFailed):
        return {"code": "unauthenticated", "message": str(exc.detail)}
    if isinstance(exc, exceptions.NotAuthenticated):
        return {"code": "unauthenticated", "message": "Authentication credentials were not provided."}
    if isinstance(exc, exceptions.PermissionDenied):
        return {"code": "permission_denied", "message": str(exc.detail)}
    if isinstance(exc, exceptions.NotFound):
        return {"code": "not_found", "message": str(exc.detail)}
    if isinstance(exc, exceptions.MethodNotAllowed):
        return {"code": "method_not_allowed", "message": str(exc.detail)}
    if isinstance(exc, exceptions.Throttled):
        return {"code": "throttled", "message": str(exc.detail)}
    if isinstance(exc, exceptions.APIException):
        error = {"code": getattr(exc, "default_code", "api_error"), "message": str(exc.detail)}
        if getattr(exc, "fields", None):
            error["fields"] = exc.fields
        return error
    return {"code": "server_error", "message": "Internal server error."}


def api_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    """Drop-in replacement for ``REST_FRAMEWORK['EXCEPTION_HANDLER']``."""
    exc = _to_drf(exc)
    response = drf_exception_handler(exc, context)
    if response is None:
        # Unhandled exception -- let Django emit the 500, but log with context.
        logger.exception("Unhandled exception in view %s", context.get("view"))
        return None

    error = _normalise(exc, response.data)
    return Response(
        data={
            "success": False,
            "data": None,
            "meta": {},
            "error": error,
        },
        status=response.status_code,
        headers=response.headers if hasattr(response, "headers") else None,
    )
