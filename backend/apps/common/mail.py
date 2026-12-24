"""Send transactional emails."""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string


def send_email(
    *,
    to: list[str],
    subject: str,
    body: str,
    template: str | None = None,
    context: Mapping[str, Any] | None = None,
) -> int:
    """Send ``body`` as plain text, plus an HTML version when given a template.

    Delivery errors propagate. The Celery tasks that call this retry on
    them; swallowing the error here would lose the email for good.
    """
    message = EmailMultiAlternatives(subject=subject, body=body, to=to)
    if template:
        message.attach_alternative(render_to_string(template, dict(context or {})), "text/html")
    return message.send()
