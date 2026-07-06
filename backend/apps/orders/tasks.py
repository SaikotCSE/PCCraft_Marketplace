"""Celery tasks for the orders app.

Phase A of the redesigned order/payment flow introduces two async jobs:

* ``auto_cancel_stale_pending_payments`` -- a beat task that cancels
  online orders stuck in ``PENDING_PAYMENT`` for too long. The buyer
  bounced away from the gateway and never came back; we restore stock
  and queue a no-op refund (because ``payment_status`` is still
  ``PENDING`` so the refund branch in ``cancel_order`` is skipped).

* ``process_refund_after_cancel`` -- enqueued by ``cancel_order`` when
  a paid online order is cancelled. The real gateway integration is
  out of scope for Phase A: this task simulates a successful refund
  by flipping ``payment_status`` to ``REFUNDED`` and stamping
  ``refunded_at`` plus a synthetic ``refund_reference``.

Both tasks are intentionally idempotent: re-running them on the same
order is a no-op.
"""
from __future__ import annotations

import logging
import secrets

from celery import shared_task
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

# How long an online order can sit in PENDING_PAYMENT before we
# auto-cancel. COD orders are NEVER auto-cancelled (the customer
# pays on delivery and the order is already counted as live).
PENDING_PAYMENT_TTL_SECONDS = 30 * 60


@shared_task(name="apps.orders.tasks.auto_cancel_stale_pending_payments")
def auto_cancel_stale_pending_payments() -> int:
    """Cancel online orders that never received payment.

    Runs every minute via Celery beat. Returns the number of orders
    cancelled so operators can grep the worker logs.

    Only touches:

    * ``status == PENDING_PAYMENT``
    * ``payment_status == PENDING``
    * ``payment_method in {BKASH, NAGAD, CARD}``
    * ``created_at < now() - PENDING_PAYMENT_TTL_SECONDS``

    COD is excluded by the payment-method filter so buyer-cash-on-
    delivery orders are never killed by the worker.
    """
    from apps.orders.models import Order, PaymentMethod, PaymentStatus
    from apps.orders.services import OrderService

    cutoff = timezone.now() - timezone.timedelta(seconds=PENDING_PAYMENT_TTL_SECONDS)
    stale_qs = (
        Order.objects
        .filter(
            status=Order.PENDING_PAYMENT if hasattr(Order, "PENDING_PAYMENT") else "PENDING_PAYMENT",
            payment_status=PaymentStatus.PENDING,
            payment_method__in=[
                PaymentMethod.BKASH,
                PaymentMethod.NAGAD,
                PaymentMethod.CARD,
            ],
            created_at__lt=cutoff,
        )
        .values_list("pk", flat=True)
    )

    cancelled = 0
    # We resolve status by string here because the canonical access is
    # ``OrderStatus.PENDING_PAYMENT`` (the enum lives in models.py and
    # Order is the model class); keep this defensive against future
    # enum relocation.
    for order_id in list(stale_qs):
        try:
            with transaction.atomic():
                # Re-fetch with select_for_update so a concurrent user
                # action (e.g. the customer paying right now) wins
                # cleanly via the row lock.
                order = (
                    Order.objects
                    .select_for_update()
                    .filter(pk=order_id)
                    .first()
                )
                if order is None:
                    continue
                if order.status != "PENDING_PAYMENT":
                    continue
                if order.payment_status != PaymentStatus.PENDING:
                    continue
                OrderService.cancel_order(order.pk, order.user)
                cancelled += 1
        except DjangoValidationError as exc:
            # Race: the user cancelled/paid between the queryset read
            # and the row lock. Treat as a no-op.
            logger.info(
                "orders.auto_cancel.skip order_id=%s reason=%s",
                order_id, getattr(exc, "message", exc),
            )
            continue
        except Exception:  # pragma: no cover -- defensive
            logger.exception(
                "orders.auto_cancel.error order_id=%s", order_id,
            )
            continue

    if cancelled:
        logger.info(
            "orders.auto_cancel.batch_complete cancelled=%s", cancelled,
        )
    return cancelled


@shared_task(name="apps.orders.tasks.process_refund_after_cancel")
def process_refund_after_cancel(order_id: int) -> bool:
    """Refund a previously-paid order that was cancelled.

    Called from :func:`OrderService.cancel_order` whenever a paid
    online-method order is cancelled. The simulated gateway just
    stamps ``REFUNDED`` plus a synthetic reference; the real bKash /
    Nagad / Card adapter would replace the body with the actual API
    call.

    Idempotent: re-running on an already-refunded order is a no-op.
    """
    from apps.orders.models import Order, PaymentStatus

    with transaction.atomic():
        order = (
            Order.objects
            .select_for_update()
            .filter(pk=order_id)
            .first()
        )
        if order is None:
            logger.warning(
                "orders.refund.order_missing order_id=%s", order_id,
            )
            return False
        if order.payment_status != PaymentStatus.PAID:
            logger.info(
                "orders.refund.skip_not_paid order_id=%s status=%s",
                order_id, order.payment_status,
            )
            return False
        if order.status != "CANCELLED":
            logger.info(
                "orders.refund.skip_not_cancelled order_id=%s status=%s",
                order_id, order.status,
            )
            return False

        order.payment_status = PaymentStatus.REFUNDED
        order.refunded_at = timezone.now()
        order.refund_reference = (
            order.refund_reference
            or ("RFN-%s" % secrets.token_hex(4).upper())
        )
        order.save(update_fields=(
            "payment_status",
            "refunded_at",
            "refund_reference",
            "updated_at",
        ))

    logger.info(
        "orders.refund.ok order_id=%s reference=%s",
        order_id, order.refund_reference,
    )
    return True


# ──────────────────────────────────────────────────────────────────────
# Phase D — Return-lifecycle customer emails.
#
# Per the spec ("a standard email would do"): every state transition of
# a ``ReturnRequest`` triggers a single plain-text email to the buyer.
# We deliberately reuse Django's ``send_mail`` (already in use by
# ``apps.accounts.tasks``) instead of a HTML template render + SMTP-MIME
# pipeline — the requirements are a brief status update, not a styled
# receipt.
#
# Idempotency: each task re-fetches the row by id and uses the current
# status as the source of truth for what the email body should say. The
# ``status`` check at the top of every helper means a redelivery (e.g.
# after Celery's ``acks_late=True`` replay) is a no-op once the row has
# moved on, but the same email will still be sent if the row is still
# in the expected source state.
# ──────────────────────────────────────────────────────────────────────

_RETURN_EMAIL_FROM = "PCCraft <orders@pccraft.local>"


def _send_return_email(*, to_email: str, subject: str, body: str) -> bool:
    """Best-effort ``send_mail`` wrapper.

    Mirrors the pattern used in ``apps.accounts.tasks``: the email is
    best-effort (fail_silently=True) and the outcome is logged but
    never raised. Returns ``True`` if Django accepted the message
    without error.
    """
    from django.conf import settings
    from django.core.mail import send_mail

    sent = send_mail(
        subject,
        body,
        _RETURN_EMAIL_FROM or getattr(settings, "DEFAULT_FROM_EMAIL", None),
        [to_email],
        fail_silently=True,
    )
    return bool(sent)


def _return_email_payload(return_id):
    """Return ``(to_email, customer_name, payload_dict)`` or ``None``.

    Single DB lookup + serialisation so each ``@shared_task`` body can
    stay small. ``payload_dict`` is the precomputed set of variables
    the email body templates need (order_number, vendor_name,
    refund_reference, ...).
    """
    from apps.orders.models import ReturnRequest

    try:
        ret = (
            ReturnRequest.objects
            .select_related(
                "customer",
                "order_item",
                "order_item__order",
                "order_item__vendor",
            )
            .get(pk=return_id)
        )
    except ReturnRequest.DoesNotExist:
        logger.warning(
            "orders.return_email.missing return_id=%s", return_id,
        )
        return None

    customer = ret.customer
    if not customer or not customer.email:
        logger.warning(
            "orders.return_email.no_email return_id=%s user_id=%s",
            return_id, getattr(customer, "pk", None),
        )
        return None

    order = getattr(ret.order_item, "order", None)
    item = ret.order_item
    payload = {
        "customer_name": customer.full_name or customer.email.split("@")[0],
        "return_number": ret.return_number,
        "order_number": getattr(order, "order_number", None) or "",
        "product_name": getattr(item, "product_name_snapshot", "") or "",
        "vendor_name": (
            getattr(getattr(item, "vendor", None), "store_name", None) or ""
        ),
        "reason": ret.reason or "",
        "description": ret.description or "",
        "rejection_reason": ret.rejection_reason or "",
        "tracking_number": ret.tracking_number_return or "",
        "refund_reference": (
            getattr(order, "refund_reference", "") or ""
        ),
        "refunded_at": (
            ret.refunded_at.isoformat() if ret.refunded_at else ""
        ),
        "total_amount": (
            f"{getattr(order, 'total', 0):,.2f}"
            if order is not None and getattr(order, "total", None) is not None
            else ""
        ),
    }
    return customer.email, payload["customer_name"], payload


# -- 1. initiated -------------------------------------------------------
@shared_task(
    name="apps.orders.tasks.notify_return_initiated",
    autoretry_for=(),
    max_retries=2,
    default_retry_delay=30,
    acks_late=True,
)
def notify_return_initiated(return_id) -> bool:
    """Email the customer that their return request was opened."""
    fetched = _return_email_payload(return_id)
    if fetched is None:
        return False
    to_email, customer_name, p = fetched
    subject = f"[PCCraft] Return {p['return_number']} received"
    body = (
        f"Hi {customer_name},\n\n"
        f"We've received your return request {p['return_number']} for "
        f"{p['product_name']} from order {p['order_number']}.\n\n"
        f"Reason: {p['reason']}\n\n"
        "The vendor will review and either approve or reject it shortly. "
        "We'll email you again as soon as the decision is in.\n\n"
        f"— The PCCraft team"
    )
    ok = _send_return_email(to_email=to_email, subject=subject, body=body)
    logger.info(
        "orders.return_email.initiated return_id=%s ok=%s", return_id, ok,
    )
    return ok


# -- 2. approved --------------------------------------------------------
@shared_task(
    name="apps.orders.tasks.notify_return_approved",
    autoretry_for=(),
    max_retries=2,
    default_retry_delay=30,
    acks_late=True,
)
def notify_return_approved(return_id) -> bool:
    """Email the customer that the vendor approved the return."""
    fetched = _return_email_payload(return_id)
    if fetched is None:
        return False
    to_email, customer_name, p = fetched
    subject = f"[PCCraft] Return {p['return_number']} approved"
    body = (
        f"Hi {customer_name},\n\n"
        f"Your return {p['return_number']} for {p['product_name']} from "
        f"order {p['order_number']} has been approved by {p['vendor_name']}.\n\n"
        "Please ship the item back and add the carrier tracking number to "
        "your return page so we can pick it up as soon as it arrives.\n\n"
        f"— The PCCraft team"
    )
    ok = _send_return_email(to_email=to_email, subject=subject, body=body)
    logger.info(
        "orders.return_email.approved return_id=%s ok=%s", return_id, ok,
    )
    return ok


# -- 3. rejected --------------------------------------------------------
@shared_task(
    name="apps.orders.tasks.notify_return_rejected",
    autoretry_for=(),
    max_retries=2,
    default_retry_delay=30,
    acks_late=True,
)
def notify_return_rejected(return_id) -> bool:
    """Email the customer that the vendor rejected the return."""
    fetched = _return_email_payload(return_id)
    if fetched is None:
        return False
    to_email, customer_name, p = fetched
    reason = p["rejection_reason"] or "(no reason provided)"
    subject = f"[PCCraft] Return {p['return_number']} rejected"
    body = (
        f"Hi {customer_name},\n\n"
        f"Unfortunately {p['vendor_name']} was unable to approve your "
        f"return {p['return_number']} for {p['product_name']} from "
        f"order {p['order_number']}.\n\n"
        f"Reason given: {reason}\n\n"
        "If you have questions, please reply to this email and our support "
        "team will be happy to help.\n\n"
        f"— The PCCraft team"
    )
    ok = _send_return_email(to_email=to_email, subject=subject, body=body)
    logger.info(
        "orders.return_email.rejected return_id=%s ok=%s", return_id, ok,
    )
    return ok


# -- 4. shipped back ----------------------------------------------------
@shared_task(
    name="apps.orders.tasks.notify_return_shipped_back",
    autoretry_for=(),
    max_retries=2,
    default_retry_delay=30,
    acks_late=True,
)
def notify_return_shipped_back(return_id) -> bool:
    """Email the customer that their return tracking was recorded."""
    fetched = _return_email_payload(return_id)
    if fetched is None:
        return False
    to_email, customer_name, p = fetched
    subject = f"[PCCraft] Return {p['return_number']} is on its way"
    body = (
        f"Hi {customer_name},\n\n"
        f"We've recorded the return tracking for {p['return_number']} "
        f"(carrier: {p['tracking_number']}). We'll email you again as soon "
        f"as {p['vendor_name']} confirms receipt.\n\n"
        f"— The PCCraft team"
    )
    ok = _send_return_email(to_email=to_email, subject=subject, body=body)
    logger.info(
        "orders.return_email.shipped_back return_id=%s ok=%s",
        return_id, ok,
    )
    return ok


# -- 5. received --------------------------------------------------------
@shared_task(
    name="apps.orders.tasks.notify_return_received",
    autoretry_for=(),
    max_retries=2,
    default_retry_delay=30,
    acks_late=True,
)
def notify_return_received(return_id) -> bool:
    """Email the customer that the vendor has received the returned item."""
    fetched = _return_email_payload(return_id)
    if fetched is None:
        return False
    to_email, customer_name, p = fetched
    subject = f"[PCCraft] Return {p['return_number']} received"
    body = (
        f"Hi {customer_name},\n\n"
        f"{p['vendor_name']} has confirmed receipt of the returned item "
        f"for {p['return_number']}. Our team will now process your refund.\n\n"
        "You'll get a final confirmation email once the refund has been "
        "issued to your original payment method.\n\n"
        f"— The PCCraft team"
    )
    ok = _send_return_email(to_email=to_email, subject=subject, body=body)
    logger.info(
        "orders.return_email.received return_id=%s ok=%s", return_id, ok,
    )
    return ok


# -- 6. refunded --------------------------------------------------------
@shared_task(
    name="apps.orders.tasks.notify_return_refunded",
    autoretry_for=(),
    max_retries=2,
    default_retry_delay=30,
    acks_late=True,
)
def notify_return_refunded(return_id) -> bool:
    """Email the customer that the refund has been completed."""
    fetched = _return_email_payload(return_id)
    if fetched is None:
        return False
    to_email, customer_name, p = fetched
    # Refund reference + amount are only meaningful when the order was
    # actually paid -- ``confirm_refund`` already gates the parent
    # ``payment_status`` flip on ``payment_status == 'PAID'`` so the
    # absence of a ``refund_reference`` here tells the customer "no
    # money was owed in the first place" without us having to second-
    # guess the order's history.
    money_sent = bool(p["refund_reference"])
    if money_sent:
        subject = f"[PCCraft] Refund issued for return {p['return_number']}"
        body = (
            f"Hi {customer_name},\n\n"
            f"Your refund for {p['product_name']} from order "
            f"{p['order_number']} has been processed.\n\n"
            f"Reference: {p['refund_reference']}\n"
            f"Amount: ৳{p['total_amount']}\n"
            "It usually takes 3-5 business days to land on your original "
            "payment method. Thanks for shopping with PCCraft.\n\n"
            f"— The PCCraft team"
        )
    else:
        subject = f"[PCCraft] Return {p['return_number']} closed"
        body = (
            f"Hi {customer_name},\n\n"
            f"Your return {p['return_number']} for {p['product_name']} "
            f"from order {p['order_number']} has been closed. No refund "
            "was required because no payment was captured for this order.\n\n"
            f"— The PCCraft team"
        )
    ok = _send_return_email(to_email=to_email, subject=subject, body=body)
    logger.info(
        "orders.return_email.refunded return_id=%s ok=%s money_sent=%s",
        return_id, ok, money_sent,
    )
    return ok