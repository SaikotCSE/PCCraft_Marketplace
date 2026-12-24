"""Celery tasks for the orders app.

* ``auto_cancel_stale_pending_payments`` -- beat job that cancels online
  orders nobody paid for, so their stock goes back on sale.
* ``process_refund_after_cancel`` -- refunds a paid order after it was
  cancelled. Simulated: there is no payment gateway yet.
* ``notify_*`` -- emails to the buyer. They retry when the mail server
  can't be reached.

Queue them through ``apps.common.jobs.enqueue`` so they only see committed
data. Running one of the first two twice does nothing the second time.
"""
from __future__ import annotations

import logging
import secrets
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.common.mail import send_email

logger = logging.getLogger(__name__)

# How long an online order can sit in PENDING_PAYMENT before we
# auto-cancel. COD orders are NEVER auto-cancelled (the customer
# pays on delivery and the order is already counted as live).
PENDING_PAYMENT_TTL_SECONDS = 30 * 60


_RETRY = {
    "autoretry_for": (OSError,),  # includes SMTPException
    "retry_backoff": 30,
    "max_retries": 3,
    "acks_late": True,
}


@shared_task(name="apps.orders.tasks.auto_cancel_stale_pending_payments")
def auto_cancel_stale_pending_payments() -> int:
    """Cancel online orders that were never paid; return how many.

    Cash-on-delivery orders are left alone: they are paid at the door.
    """
    from apps.orders.models import Order, OrderStatus, PaymentMethod, PaymentStatus
    from apps.orders.services import OrderService

    unpaid = Order.objects.filter(
        status=OrderStatus.PENDING_PAYMENT,
        payment_status=PaymentStatus.PENDING,
        created_at__lt=timezone.now() - timedelta(seconds=PENDING_PAYMENT_TTL_SECONDS),
    ).exclude(payment_method=PaymentMethod.COD)

    cancelled = 0
    for order_id in list(unpaid.values_list("pk", flat=True)):
        try:
            with transaction.atomic():
                # Checked again under the lock: the buyer may be paying now.
                order = (
                    unpaid.select_related("user")
                    .select_for_update(of=("self",))
                    .filter(pk=order_id)
                    .first()
                )
                if order is None:
                    continue
                OrderService.cancel_order(order.pk, order.user)
        except Exception:  # one bad order must not block the others
            logger.exception("orders.auto_cancel.error order_id=%s", order_id)
        else:
            cancelled += 1
    if cancelled:
        logger.info("orders.auto_cancel.batch_complete cancelled=%s", cancelled)
    return cancelled


@shared_task(name="apps.orders.tasks.process_refund_after_cancel")
def process_refund_after_cancel(order_id: str) -> bool:
    """Send back whatever a cancelled order still holds of the buyer's money."""
    from apps.orders.models import Order, OrderStatus, PaymentStatus
    from apps.orders.services import OrderService

    with transaction.atomic():
        order = (
            Order.objects.select_for_update()
            .filter(
                pk=order_id,
                status=OrderStatus.CANCELLED,
                payment_status=PaymentStatus.PAID,
            )
            .first()
        )
        if order is None:
            logger.info("orders.refund.skip order_id=%s", order_id)
            return False
        OrderService.record_refund(
            order,
            order.total - order.refunded_amount,
            "RFN-" + secrets.token_hex(4).upper(),
        )
    logger.info("orders.refund.ok order_id=%s reference=%s", order_id, order.refund_reference)
    return True


# ---------------------------------------------------------------------------
# Emails to the buyer
# ---------------------------------------------------------------------------
def _greeting(user) -> str:
    return user.full_name or user.email.split("@")[0]


@shared_task(name="apps.orders.tasks.notify_order_placed", **_RETRY)
def notify_order_placed(order_id: str) -> int:
    """Confirm to the buyer that the order went through."""
    from apps.orders.models import Order, PaymentMethod

    order = Order.all_objects.select_related("user").filter(pk=order_id).first()
    if order is None:
        logger.warning("orders.notify_order_placed order_id=%s not found", order_id)
        return 0
    order_url = f"{settings.FRONTEND_URL}/orders/{order.order_number}"
    total = f"৳{order.total:,.2f}"
    if order.payment_method == PaymentMethod.COD:
        payment_note = f"Please have {total} ready when the courier arrives."
    else:
        payment_note = (
            f"If you haven't paid the {total} yet, please do so within "
            f"{PENDING_PAYMENT_TTL_SECONDS // 60} minutes, or the order is cancelled."
        )
    return send_email(
        to=[order.user.email],
        subject=f"[PCCraft] We received your order {order.order_number}",
        body=(
            f"Hi {_greeting(order.user)},\n\n"
            f"Thanks for your order {order.order_number}. The total is {total}.\n\n"
            f"{payment_note}\n\n"
            f"Track it here:\n{order_url}\n\n"
            "— The PCCraft team"
        ),
        template="emails/order_confirmed.html",
        context={
            "customer_name": _greeting(order.user),
            "order_number": order.order_number,
            "total_amount": total,
            "payment_note": payment_note,
            "order_url": order_url,
        },
    )


def _email_buyer_about_return(return_id: str, subject: str, message: str) -> int:
    """Send one return update. ``{placeholders}`` are filled from the return."""
    from apps.orders.models import ReturnRequest

    ret = (
        ReturnRequest.all_objects
        .select_related("customer", "order_item__order", "order_item__vendor")
        .filter(pk=return_id)
        .first()
    )
    if ret is None:
        logger.warning("orders.return_email return_id=%s not found", return_id)
        return 0
    item = ret.order_item
    details = {
        "number": ret.return_number,
        "product": item.product_name_snapshot,
        "order": item.order.order_number,
        "store": item.vendor.store_name,
        "reason": ret.get_reason_display(),
        "rejection": ret.rejection_reason,
        "tracking": ret.tracking_number_return,
        "refund": (
            f"We have refunded ৳{ret.refund_amount:,.2f} to your original payment "
            "method. It usually arrives within 3-5 business days."
            if ret.refund_amount is not None
            else "No refund was needed, because this order was never paid."
        ),
    }
    return send_email(
        to=[ret.customer.email],
        subject="[PCCraft] " + subject.format(**details),
        body=(
            f"Hi {_greeting(ret.customer)},\n\n"
            + message.format(**details)
            + f"\n\nYour return:\n{settings.FRONTEND_URL}/returns/{ret.pk}"
            + "\n\n— The PCCraft team"
        ),
    )


@shared_task(name="apps.orders.tasks.notify_return_initiated", **_RETRY)
def notify_return_initiated(return_id: str) -> int:
    return _email_buyer_about_return(
        return_id,
        "Return {number} opened",
        "We received your return request {number} for {product} from order {order}.\n\n"
        "Reason: {reason}\n\n"
        "{store} will review it, and we'll email you their decision.",
    )


@shared_task(name="apps.orders.tasks.notify_return_approved", **_RETRY)
def notify_return_approved(return_id: str) -> int:
    return _email_buyer_about_return(
        return_id,
        "Return {number} approved",
        "{store} approved your return {number} for {product} from order {order}.\n\n"
        "Please send the item back and add the tracking number to your return page.",
    )


@shared_task(name="apps.orders.tasks.notify_return_rejected", **_RETRY)
def notify_return_rejected(return_id: str) -> int:
    return _email_buyer_about_return(
        return_id,
        "Return {number} was not approved",
        "{store} did not approve your return {number} for {product} from order {order}.\n\n"
        "Their reason: {rejection}",
    )


@shared_task(name="apps.orders.tasks.notify_return_shipped_back", **_RETRY)
def notify_return_shipped_back(return_id: str) -> int:
    return _email_buyer_about_return(
        return_id,
        "Return {number} is on its way",
        "We saved the tracking number {tracking} for return {number}. "
        "We'll email you when {store} receives the item.",
    )


@shared_task(name="apps.orders.tasks.notify_return_received", **_RETRY)
def notify_return_received(return_id: str) -> int:
    return _email_buyer_about_return(
        return_id,
        "Return {number} arrived",
        "{store} received the item for return {number}. We'll now process your refund "
        "and email you when it's done.",
    )


@shared_task(name="apps.orders.tasks.notify_return_refunded", **_RETRY)
def notify_return_refunded(return_id: str) -> int:
    return _email_buyer_about_return(
        return_id,
        "Return {number} is complete",
        "Your return {number} for {product} from order {order} is complete.\n\n{refund}",
    )
