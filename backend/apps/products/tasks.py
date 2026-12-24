"""Celery tasks for the products app."""
from __future__ import annotations

import logging

from celery import shared_task
from django.conf import settings
from django.db import transaction

from apps.common.mail import send_email

logger = logging.getLogger(__name__)


@shared_task(name="apps.products.tasks.send_stock_alerts")
def send_stock_alerts() -> int:
    """Email everybody who waits for a product that is on sale again.

    A beat job, because stock comes back in many ways: a vendor's edit, a
    cancelled order, a return, a product that is made public again. An alert
    is deleted after its email; when the mail server can't be reached, it
    stays for the next run.
    """
    from apps.products.models import Product, StockAlert

    due = StockAlert.objects.filter(
        user__is_active=True,
        product__in=Product.objects.public().filter(stock_quantity__gt=0),
    )
    sent = 0
    for alert_id in list(due.values_list("pk", flat=True)[:500]):
        with transaction.atomic():
            alert = (
                due.select_related("user", "product")
                .select_for_update(of=("self",), skip_locked=True)
                .filter(pk=alert_id)
                .first()
            )
            if alert is None:  # sold out again, or another worker has it
                continue
            try:
                _send(alert)
            except OSError:  # includes SMTPException
                logger.exception("products.stock_alerts.mail_failed sent=%s", sent)
                break
            alert.delete()
        sent += 1
    return sent


def _send(alert) -> None:
    product, user = alert.product, alert.user
    send_email(
        to=[user.email],
        subject=f"[PCCraft] {product.name} is back in stock",
        body=(
            f"Hi {user.full_name or user.email.split('@')[0]},\n\n"
            f"{product.name} is back in stock for ৳{product.effective_price:,.2f}.\n\n"
            f"{settings.FRONTEND_URL}/products/{product.slug}\n\n"
            "You asked us for this email. We won't send another one for this "
            "product unless you ask again.\n\n"
            "— The PCCraft team"
        ),
    )
