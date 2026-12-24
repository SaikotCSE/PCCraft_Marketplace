"""Celery tasks for the ``accounts`` app.

Every task here sends one email. They are queued through
``apps.common.jobs.enqueue``, so they only run for committed changes, and
they retry when the mail server cannot be reached.
"""
from __future__ import annotations

import logging

from celery import shared_task
from django.conf import settings

from apps.common.mail import send_email

logger = logging.getLogger(__name__)

# ``SMTPException`` is an ``OSError`` too, so this covers refused
# connections, timeouts and errors reported by the server.
_RETRY = {
    "autoretry_for": (OSError,),
    "retry_backoff": 30,
    "max_retries": 3,
    "acks_late": True,
}


@shared_task(name="apps.accounts.tasks.notify_admins_new_vendor", **_RETRY)
def notify_admins_new_vendor(vendor_profile_id: int) -> int:
    """Tell every active staff member that a vendor is awaiting review."""
    from apps.accounts.models import CustomUser, VendorProfile

    profile = (
        VendorProfile.all_objects.select_related("user").filter(pk=vendor_profile_id).first()
    )
    if profile is None:
        logger.warning("accounts.notify_admins_new_vendor profile_id=%s not found", vendor_profile_id)
        return 0
    staff_emails = list(
        CustomUser.objects.filter(is_staff=True, is_active=True).values_list("email", flat=True)
    )
    if not staff_emails:
        logger.warning("accounts.notify_admins_new_vendor: there are no staff accounts")
        return 0
    return send_email(
        to=staff_emails,
        subject=f"[PCCraft] New vendor application -- {profile.store_name}",
        body=(
            "A new vendor has registered and is awaiting review.\n\n"
            f"  Store:   {profile.store_name}\n"
            f"  Owner:   {profile.owner_name}\n"
            f"  Email:   {profile.user.email}\n"
            f"  License: {profile.trade_license_number}\n\n"
            f"Review it at {settings.FRONTEND_URL}/admin/vendors"
        ),
    )


@shared_task(name="apps.accounts.tasks.notify_vendor_decision", **_RETRY)
def notify_vendor_decision(vendor_profile_id: int, status: str, reason: str = "") -> int:
    """Tell a vendor that staff approved, rejected or questioned the application.

    ``status`` and ``reason`` are passed in rather than re-read, so the email
    describes the decision that queued it even if staff changed it since.
    """
    from apps.accounts.models import VendorProfile, VendorStatus

    profile = (
        VendorProfile.all_objects.select_related("user").filter(pk=vendor_profile_id).first()
    )
    if profile is None:
        logger.warning("accounts.notify_vendor_decision profile_id=%s not found", vendor_profile_id)
        return 0

    profile_url = f"{settings.FRONTEND_URL}/vendor/profile"
    dashboard_url = f"{settings.FRONTEND_URL}/vendor"
    context = {
        "vendor_name": profile.owner_name,
        "store_name": profile.store_name,
        "rejection_reason": reason,
        "dashboard_url": dashboard_url,
        "profile_url": profile_url,
    }
    if status == VendorStatus.APPROVED:
        return send_email(
            to=[profile.user.email],
            subject="[PCCraft] Your vendor application was approved",
            body=(
                f"Hi {profile.owner_name},\n\n"
                f"Your store {profile.store_name} has been approved. You can now "
                f"list products from your dashboard:\n{dashboard_url}\n\n"
                "— The PCCraft team"
            ),
            template="emails/vendor_approved.html",
            context=context,
        )
    if status == VendorStatus.REJECTED:
        opening = f"Your vendor application for {profile.store_name} was not approved."
        subject = "[PCCraft] Your vendor application was not approved"
        template = "emails/vendor_rejected.html"
    else:
        opening = f"We need more information to review {profile.store_name}."
        subject = "[PCCraft] More information needed for your vendor application"
        template = None
    return send_email(
        to=[profile.user.email],
        subject=subject,
        body=(
            f"Hi {profile.owner_name},\n\n{opening}\n\n{reason}\n\n"
            f"Sign in to update your documents and resubmit:\n{profile_url}\n\n"
            "— The PCCraft team"
        ),
        template=template,
        context=context,
    )


@shared_task(name="apps.accounts.tasks.send_verification_email", **_RETRY)
def send_verification_email(user_id: str, code: str, purpose: str, code_id: str | None = None) -> int:
    """Email a 6-digit code to the user.

    The code travels in the task payload because the database only holds a
    salted hash of it.
    """
    from apps.accounts.models import CustomUser, EmailVerificationCode

    user = CustomUser.all_objects.filter(pk=user_id).first()
    if user is None:
        logger.warning("accounts.send_verification_email user_id=%s not found", user_id)
        return 0
    if purpose == EmailVerificationCode.Purpose.PASSWORD_RESET:
        subject = "[PCCraft] Your password reset code"
        intro = "Your PCCraft password reset code is"
    else:
        subject = "[PCCraft] Your verification code"
        intro = "Your PCCraft verification code is"
    sent = send_email(
        to=[user.email],
        subject=subject,
        body=(
            f"Hi {user.full_name or user.email.split('@')[0]},\n\n"
            f"{intro}: {code}\n\n"
            "It expires in 15 minutes. If you didn't request this, you can "
            "safely ignore this email.\n\n"
            "— The PCCraft team"
        ),
    )
    logger.info(
        "accounts.send_verification_email user_id=%s purpose=%s code_id=%s sent=%d",
        user_id, purpose, code_id, sent,
    )
    return sent
