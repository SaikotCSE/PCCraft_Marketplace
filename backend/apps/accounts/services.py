"""Auth business-logic layer.

Per spec §Module 1: *"all views call services only -- no logic in views"*.
``AuthService`` is a class-with-static-methods -- there is no instance
state to preserve, and the call sites read like:

    AuthService.register_customer(serializer.validated_data)

If we ever need per-request state (rate limiting, audit hooks), add a
``__init__`` and inject via DRF's view init.
"""
from __future__ import annotations

import logging
import secrets
from collections import Counter
from collections.abc import Mapping
from datetime import timedelta
from typing import Any

from django.contrib.auth import authenticate
from django.contrib.auth.models import update_last_login
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import (
    BusinessType,
    CustomerProfile,
    CustomUser,
    EmailVerificationCode,
    UserRole,
    VendorProfile,
    VendorStatus,
)
from apps.accounts.tokens import RotatingRefreshToken
from apps.common.audit import log_action
from apps.common.jobs import enqueue
from apps.common.security import AccountLockoutPolicy

logger = logging.getLogger(__name__)


class AuthServiceError(Exception):
    """Raised by AuthService for *expected* user-facing failures.

    Views translate this into a 400/401 envelope response -- never a 500.
    """

    def __init__(self, message: str, *, code: str = "auth_error", fields: Mapping[str, str] | None = None):
        super().__init__(message)
        self.message = str(message)
        self.code = code
        self.fields = dict(fields or {})


class AuthService:
    """Stateless facade over registration + login + token logic."""

    # ───────────────────────── registration ─────────────────────────
    @staticmethod
    @transaction.atomic
    def register_customer(data: Mapping[str, Any]) -> tuple[CustomUser, CustomerProfile]:
        """Create the user + customer profile in a single transaction.

        ``data`` keys:
            email, password, full_name, phone,
            date_of_birth (optional), gender (optional), avatar (optional)

        Re-registration semantics: while the row is a half-finished
        customer sign-up (see ``CustomUser.can_restart_signup``) a new POST
        replaces the password and profile fields and issues a fresh OTP, so
        a customer can resubmit the form until they verify. In every other
        case the email is taken.
        """
        password = data.get("password")
        if not password:
            raise AuthServiceError("Password is required.", code="missing_password")

        email = CustomUser.objects.normalize_email(data["email"]).lower()
        existing = (
            CustomUser.all_objects.select_for_update().filter(email__iexact=email).first()
        )
        if existing is not None:
            if not existing.can_restart_signup:
                raise AuthServiceError(
                    "An account with this email already exists.",
                    code="email_taken",
                    fields={"email": "Email already registered."},
                )
            existing.set_password(password)
            existing.full_name = data.get("full_name", existing.full_name)
            existing.phone = data.get("phone", existing.phone)
            existing.date_of_birth = data.get("date_of_birth", existing.date_of_birth)
            existing.gender = data.get("gender", existing.gender)
            avatar = data.get("avatar")
            if avatar:
                existing.avatar = avatar
            existing.failed_login_attempts = 0
            existing.is_locked = False
            existing.last_failed_login = None
            existing.save()
            profile, _ = CustomerProfile.objects.get_or_create(user=existing)
            AuthService.issue_verification_code(
                user=existing,
                purpose=EmailVerificationCode.Purpose.SIGNUP,
            )
            logger.info(
                "accounts.register_customer re-issue ok user_id=%s", existing.pk
            )
            return existing, profile

        user = CustomUser.objects.create_user(
            email=email,
            password=password,
            full_name=data.get("full_name", ""),
            phone=data.get("phone", ""),
            role=UserRole.CUSTOMER,
            date_of_birth=data.get("date_of_birth"),
            gender=data.get("gender", ""),
            avatar=data.get("avatar"),
        )
        # The post_save signal may have already created the profile;
        # ``get_or_create`` is the idempotent contract.
        profile, _ = CustomerProfile.objects.get_or_create(user=user)
        # Until this code is consumed ``is_verified`` stays False, which is
        # what blocks login. ``is_active`` only ever means "not suspended".
        AuthService.issue_verification_code(
            user=user,
            purpose=EmailVerificationCode.Purpose.SIGNUP,
        )
        logger.info("accounts.register_customer ok user_id=%s", user.pk)
        return user, profile

    @staticmethod
    @transaction.atomic
    def register_vendor(data: Mapping[str, Any], files: Mapping[str, Any] | None = None) -> tuple[CustomUser, VendorProfile]:
        """Create the user + vendor profile (status=PENDING) + notify staff.

        ``data`` is the validated multipart body minus files. ``files``
        is ``request.FILES`` (or None for tests calling directly).

        Required files: ``trade_license_doc``, ``nid_doc``.
        """
        files = files or {}
        password = data.get("password")
        if not password:
            raise AuthServiceError("Password is required.", code="missing_password")

        email = CustomUser.objects.normalize_email(data["email"]).lower()
        if CustomUser.all_objects.filter(email__iexact=email).exists():
            raise AuthServiceError(
                "An account with this email already exists.",
                code="email_taken",
                fields={"email": "Email already registered."},
            )

        user = CustomUser.objects.create_user(
            email=email,
            password=password,
            full_name=data.get("owner_name") or data.get("full_name", ""),
            phone=data.get("phone", ""),
            role=UserRole.VENDOR,
        )

        trade_license_doc = files.get("trade_license_doc")
        nid_doc = files.get("nid_doc")
        if not trade_license_doc or not nid_doc:
            raise AuthServiceError(
                "Trade license document and NID document are required.",
                code="missing_documents",
            )

        profile = VendorProfile.objects.create(
            user=user,
            business_name=data.get("business_name", ""),
            owner_name=data.get("owner_name", ""),
            business_type=data.get("business_type", BusinessType.SOLE_PROP),
            business_phone=data.get("business_phone", ""),
            trade_license_number=data.get("trade_license_number", ""),
            trade_license_doc=trade_license_doc,
            nid_number=data.get("nid_number", ""),
            nid_doc=nid_doc,
            business_address=data.get("business_address", {}),
            store_name=data.get("store_name") or data.get("business_name", ""),
            store_description=data.get("store_description", ""),
            store_contact_email=data.get("store_contact_email", ""),
            vendor_return_policy=data.get("vendor_return_policy", ""),
            low_stock_threshold=data.get("low_stock_threshold", 5),
            status=VendorStatus.PENDING,
        )

        from apps.accounts.tasks import notify_admins_new_vendor

        enqueue(notify_admins_new_vendor, profile.pk)
        logger.info("accounts.register_vendor ok user_id=%s store=%s", user.pk, profile.store_slug)
        return user, profile

    @staticmethod
    def ensure_vendor_profile(user: CustomUser) -> VendorProfile:
        """Return the vendor's profile, creating a draft when there is none.

        A user whose role was changed to vendor by an admin never filled in the
        application form. The draft starts as ``INFO_REQUESTED`` so the vendor
        is told what is missing and cannot sell before staff approve it.
        """
        try:
            return user.vendor_profile
        except VendorProfile.DoesNotExist:
            name = user.full_name or user.email.split("@")[0]
            return VendorProfile.objects.create(
                user=user,
                business_name=name,
                owner_name=name,
                store_name=name[:120],
                status=VendorStatus.INFO_REQUESTED,
                rejection_reason=(
                    "Complete your business details and upload your trade licence "
                    "and NID so we can review your store."
                ),
            )

    # ───────────────────────── email OTP (verification) ─────────────────────────
    # These three methods back ``VerifyEmailView`` and ``ResendOTPView``:
    #
    # * ``issue_verification_code``   — create + send a new OTP (used by
    #     ``register_customer`` and ``resend_verification_code``).
    # * ``verify_email``              — atomically consume a code, flip
    #     ``user.is_verified=True``, mint a JWT pair.
    # * ``resend_verification_code``  — invalidate any pending codes and
    #     issue a fresh one. Silently no-ops when the email is unknown or
    #     already verified (so callers can't enumerate accounts).
    #
    # OTP tunables live as constants here; moving them to ``settings`` is
    # out of scope until we prove we need per-environment overrides.
    OTP_CODE_LENGTH = 6
    OTP_EXPIRY_MINUTES = 15
    OTP_RESEND_COOLDOWN_SECONDS = 60
    OTP_MAX_ATTEMPTS = 5

    @staticmethod
    def _generate_otp_code(length: int = 6) -> str:
        """Return a zero-padded random numeric OTP of ``length`` digits."""
        # ``secrets.randbelow`` is the canonical secure-source; we keep
        # the digit count in a known range so leading zeros are preserved.
        upper = 10 ** length
        return f"{secrets.randbelow(upper):0{length}d}"

    @staticmethod
    @transaction.atomic
    def issue_verification_code(
        *,
        user: CustomUser,
        purpose: str = EmailVerificationCode.Purpose.SIGNUP,
    ) -> tuple[EmailVerificationCode, str]:
        """Create a fresh OTP row for ``user`` and email the plaintext.

        Any *unused, unexpired* row for this user + purpose is invalidated
        first (we mark them ``is_active=False``) so only the latest code
        is in play. The plaintext code is hashed before persistence.

        Returns the new :class:`EmailVerificationCode` row and the
        plaintext code (the latter is what we ship off via the Celery
        task — the worker must NOT re-fetch from DB).
        """
        now = timezone.now()
        EmailVerificationCode.objects.filter(
            user=user,
            purpose=purpose,
            is_active=True,
            used_at__isnull=True,
            expires_at__gt=now,
        ).update(is_active=False)
        code = AuthService._generate_otp_code(AuthService.OTP_CODE_LENGTH)
        # ``created_at`` is the salt prefix in ``EmailVerificationCode.compute_hash``.
        # We must (a) create the row with ``created_at`` set, (b) save, then
        # (c) compute the hash using the *persisted* ``created_at`` -- the
        # in-memory value can drift by a microsecond on ``auto_now_add`` and
        # the round-trip then fails to match. We then save ``code_hash`` in
        # a second pass to keep the salt and the hash in lock-step.
        row = EmailVerificationCode(
            user=user,
            purpose=purpose,
            expires_at=now + timedelta(minutes=AuthService.OTP_EXPIRY_MINUTES),
            created_at=now,
        )
        row.save()
        # ``created_at`` is now exactly what the DB persisted. Compute
        # the hash against that, then write it back.
        row.code_hash = row.compute_hash(code)
        row.save(update_fields=["code_hash", "updated_at"])
        from apps.accounts.tasks import send_verification_email

        enqueue(send_verification_email, str(user.pk), code, purpose, str(row.pk))
        logger.info(
            "accounts.issue_verification_code ok user_id=%s purpose=%s code_id=%s",
            user.pk, purpose, row.pk,
        )
        return row, code

    @staticmethod
    def _consume_code(
        *,
        user: CustomUser,
        code: str,
        purpose: str,
        ip_address: str | None,
    ) -> None:
        """Mark the user's current code as used, or raise ``AuthServiceError``.

        The error is raised only after the transaction has committed. Raising
        inside it would roll back the ``attempts`` counter, and the limit on
        guesses would never be reached.
        """
        failure: AuthServiceError | None = None
        with transaction.atomic():
            # Lock the row so two requests can't consume the same code.
            row = (
                EmailVerificationCode.objects
                .select_for_update()
                .filter(user=user, purpose=purpose, used_at__isnull=True)
                .order_by("-created_at")
                .first()
            )
            if row is None:
                failure = AuthServiceError(
                    "No active verification code. Please request a new one.",
                    code="no_active_code",
                )
            elif row.is_expired:
                row.is_active = False
                failure = AuthServiceError(
                    "The verification code has expired. Please request a new one.",
                    code="code_expired",
                )
            elif row.matches(code):
                row.used_at = timezone.now()
                row.is_active = False
            else:
                row.attempts += 1
                row.last_attempt_ip = ip_address or row.last_attempt_ip
                if row.attempts >= AuthService.OTP_MAX_ATTEMPTS:
                    row.is_active = False
                    failure = AuthServiceError(
                        "Too many failed attempts. Please request a new code.",
                        code="too_many_attempts",
                    )
                else:
                    failure = AuthServiceError(
                        "The code you entered is incorrect.",
                        code="invalid_code",
                    )
            if row is not None:
                row.save(update_fields=[
                    "used_at", "is_active", "attempts", "last_attempt_ip", "updated_at",
                ])
        if failure is not None:
            raise failure

    @staticmethod
    def verify_email(
        *,
        email: str,
        code: str,
        ip_address: str | None = None,
    ) -> tuple[CustomUser, dict[str, str]]:
        """Consume a sign-up code and return ``(user, tokens)``.

        The caller can hand the tokens straight to the frontend, which saves
        the customer a separate login right after verifying.

        Raises ``AuthServiceError`` with a distinct ``code`` for every failure
        mode; views surface them without modification.
        """
        user = CustomUser.all_objects.filter(email__iexact=(email or "").strip()).first()
        if user is None or not user.is_active or not user.is_customer:
            raise AuthServiceError("Invalid code or email.", code="not_found")
        if user.is_verified:
            raise AuthServiceError(
                "This email is already verified.",
                code="already_verified",
            )
        AuthService._consume_code(
            user=user,
            code=(code or "").strip(),
            purpose=EmailVerificationCode.Purpose.SIGNUP,
            ip_address=ip_address,
        )
        user.is_verified = True
        user.save(update_fields=["is_verified", "updated_at"])
        update_last_login(None, user)
        logger.info("accounts.verify_email ok user_id=%s", user.pk)
        return user, AuthService.issue_tokens(user)

    @staticmethod
    def _cooldown_remaining(user: CustomUser, purpose: str) -> int:
        """Seconds until another code may be sent, 0 when it is allowed now."""
        # ``all_objects``: a used or invalidated code still counts, otherwise
        # burning one would open the door to unlimited emails.
        latest = (
            EmailVerificationCode.all_objects.filter(user=user, purpose=purpose)
            .order_by("-created_at")
            .first()
        )
        if latest is None:
            return 0
        elapsed = (timezone.now() - latest.created_at).total_seconds()
        return max(0, int(AuthService.OTP_RESEND_COOLDOWN_SECONDS - elapsed))

    @staticmethod
    def resend_verification_code(*, email: str) -> None:
        """Issue a fresh sign-up OTP, respecting a per-user cooldown.

        Error codes (raised as :class:`AuthServiceError`)::

        * ``"not_found"``        — no open sign-up for that email. The view
          hides this behind a generic 200 so accounts can't be enumerated.
        * ``"resend_too_soon"``  — a code was issued less than
          ``OTP_RESEND_COOLDOWN_SECONDS`` ago. Surfaces as HTTP 429.
        """
        user = CustomUser.all_objects.filter(email__iexact=(email or "").strip()).first()
        if user is None or not user.can_restart_signup:
            raise AuthServiceError("No account matches that email.", code="not_found")
        wait = AuthService._cooldown_remaining(user, EmailVerificationCode.Purpose.SIGNUP)
        if wait:
            raise AuthServiceError(
                "Please wait a moment before requesting a new code.",
                code="resend_too_soon",
                fields={"email": f"Try again in {wait}s."},
            )
        AuthService.issue_verification_code(user=user)

    # ───────────────────────── passwords ─────────────────────────
    @staticmethod
    def request_password_reset(*, email: str) -> None:
        """Email a reset code when the account exists; otherwise do nothing.

        Never raises for an unknown or suspended account, so the endpoint
        gives the same answer for every address.
        """
        user = CustomUser.all_objects.filter(email__iexact=(email or "").strip()).first()
        if user is None or not user.is_active:
            logger.info("accounts.password_reset ignored, no active account")
            return
        purpose = EmailVerificationCode.Purpose.PASSWORD_RESET
        if AuthService._cooldown_remaining(user, purpose):
            return
        AuthService.issue_verification_code(user=user, purpose=purpose)

    @staticmethod
    def reset_password(
        *,
        email: str,
        code: str,
        new_password: str,
        ip_address: str | None = None,
    ) -> None:
        """Set a new password after checking the emailed reset code."""
        user = CustomUser.all_objects.filter(email__iexact=(email or "").strip()).first()
        if user is None or not user.is_active:
            # Same answer as a wrong code, so the endpoint doesn't reveal
            # which addresses have an account.
            raise AuthServiceError("The code you entered is incorrect.", code="invalid_code")
        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as exc:
            raise AuthServiceError(
                exc.messages[0], code="weak_password", fields={"new_password": exc.messages},
            ) from exc
        AuthService._consume_code(
            user=user,
            code=(code or "").strip(),
            purpose=EmailVerificationCode.Purpose.PASSWORD_RESET,
            ip_address=ip_address,
        )
        AuthService.set_password(user, new_password)
        if user.is_customer and not user.is_verified:
            # The code reached this mailbox, which is all sign-up checks too.
            user.is_verified = True
            user.save(update_fields=["is_verified", "updated_at"])
        AccountLockoutPolicy.reset(user)
        logger.info("accounts.reset_password ok user_id=%s", user.pk)

    @staticmethod
    @transaction.atomic
    def set_password(user: CustomUser, new_password: str) -> None:
        """Change the password and sign the user out everywhere."""
        user.set_password(new_password)
        user.save(update_fields=["password", "updated_at"])
        AuthService.revoke_sessions(user)

    @staticmethod
    def revoke_sessions(user: CustomUser) -> None:
        """Blacklist every refresh token the user still holds."""
        tokens = OutstandingToken.objects.filter(
            user=user, expires_at__gt=timezone.now(), blacklistedtoken__isnull=True,
        )
        BlacklistedToken.objects.bulk_create(
            [BlacklistedToken(token=token) for token in tokens], ignore_conflicts=True,
        )

    # ───────────────────────── login / logout ─────────────────────────
    @staticmethod
    def authenticate_login(email: str, password: str, expected_role: str) -> CustomUser:
        """Check the credentials and that the account may use this portal.

        Raises ``AuthServiceError`` with one of these codes:
        ``unauthenticated``, ``account_disabled``, ``email_not_verified`` or
        ``role_mismatch``. All but the first mean the password was correct.
        """
        email = (email or "").strip().lower()
        user = authenticate(username=email, password=password)
        if user is None:
            # Django refuses inactive users before looking at the password.
            # Only tell the rightful owner that the account is suspended.
            suspended = CustomUser.all_objects.filter(email__iexact=email, is_active=False).first()
            if suspended is not None and suspended.check_password(password):
                raise AuthServiceError(
                    "This account has been suspended. Please contact support.",
                    code="account_disabled",
                )
            raise AuthServiceError("Invalid email or password.", code="unauthenticated")
        if user.role != expected_role:
            raise AuthServiceError(
                "This account does not have the selected role.",
                code="role_mismatch",
            )
        # Only customers confirm their email with a code. Vendors are vetted by
        # staff instead, and have to be able to sign in while that is pending to
        # see the decision and upload missing documents; everything they could
        # sell with is gated on ``IsApprovedVendor``.
        if user.is_customer and not user.is_verified:
            raise AuthServiceError(
                "Please verify your email before signing in. "
                "Check your inbox for the 6-digit code.",
                code="email_not_verified",
            )
        update_last_login(None, user)
        return user

    @staticmethod
    def refresh_session(refresh_token: str) -> tuple[CustomUser, dict[str, str]]:
        """Trade a refresh token for a new pair; the old one stops working.

        It does work for another half a minute, see :class:`RotatingRefreshToken`.
        """
        try:
            token = RotatingRefreshToken(refresh_token)
            user = CustomUser.all_objects.filter(pk=token.payload.get("user_id")).first()
            if user is None or not user.is_active:
                raise TokenError("The account is gone or suspended.")
            token.blacklist()
        except (TokenError, DjangoValidationError) as exc:
            raise AuthServiceError(
                "Refresh token is invalid or expired.", code="invalid_token",
            ) from exc
        # Minted from the user row, so a changed role takes effect here.
        tokens = AuthService.issue_tokens(user)
        token.remember_successor(tokens["refresh"])
        return user, tokens

    @staticmethod
    def issue_tokens(user: CustomUser) -> dict[str, str]:
        """Mint a fresh access+refresh JWT pair (with role embedded)."""
        refresh = RefreshToken.for_user(user)
        refresh["role"] = user.role
        refresh["full_name"] = user.full_name
        refresh["is_verified"] = user.is_verified
        return {"access": str(refresh.access_token), "refresh": str(refresh)}

    @staticmethod
    def end_session(refresh_token: str | None) -> None:
        """Make sure the token can't be used any more, if it still could."""
        try:
            RefreshToken(refresh_token or "").blacklist()
        except TokenError:
            logger.info("accounts.end_session: the token was not usable anyway")


# ====================================================================
# Admin user & vendor moderation — Module 9
# ====================================================================
class UserAdminServiceError(Exception):
    """Typed error for admin user moderation.

    Views read ``exc.http_status`` to map a failure to a DRF response.
    """

    DEFAULT_HTTP_STATUS = 400

    def __init__(
        self,
        code: str,
        message: str,
        *,
        fields: dict | None = None,
        http_status: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields or {}
        self.http_status = http_status or self.DEFAULT_HTTP_STATUS


class VendorAdminServiceError(Exception):
    """Typed error for admin vendor moderation."""

    DEFAULT_HTTP_STATUS = 400

    def __init__(
        self,
        code: str,
        message: str,
        *,
        fields: dict | None = None,
        http_status: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields or {}
        self.http_status = http_status or self.DEFAULT_HTTP_STATUS


class UserAdminService:
    """Business-logic for admin user moderation.

    Per spec §Module 9 (lines 3119-3162):

    * Admins can list users across roles.
    * Suspend / activate / unlock / soft-delete / change-role all
      require a ``reason`` (or ``role`` for change-role) and record an
      audit entry.
    * Admins cannot operate on themselves — self-action is refused
      with ``code='self_action_forbidden'``.
    """

    @staticmethod
    def list_users(*, search: str | None = None, role: str | None = None, status: str | None = None):
        """Return a queryset of :class:`CustomUser`. Uses ``all_objects``
        so admins see suspended / soft-deleted accounts too.

        ``status`` is ``active``, ``inactive`` (alias ``suspended``) or
        ``locked``; ``search`` matches email, name and phone.
        """
        qs = CustomUser.all_objects.select_related("vendor_profile")
        if role:
            qs = qs.filter(role=role)
        if status == "active":
            qs = qs.filter(is_active=True)
        elif status in {"inactive", "suspended"}:
            qs = qs.filter(is_active=False)
        elif status == "locked":
            qs = qs.filter(is_locked=True)
        term = (search or "").strip()
        if term:
            qs = qs.filter(
                Q(email__icontains=term)
                | Q(full_name__icontains=term)
                | Q(phone__icontains=term)
            )
        return qs.order_by("-created_at")

    @staticmethod
    def get_user(user_id) -> CustomUser:
        """Fetch a user by primary key (including soft-deleted).

        Args:
            user_id: Primary key of the user.

        Returns:
            CustomUser instance (uses ``all_objects`` so soft-deleted
            users are still findable for admin views).

        Raises:
            UserAdminServiceError: With ``code="not_found"`` and HTTP
                status 404 if no user matches ``user_id``.
        """
        try:
            return CustomUser.all_objects.get(pk=user_id)
        except CustomUser.DoesNotExist as exc:
            raise UserAdminServiceError(
                "not_found",
                "User not found.",
                fields={"user_id": "No user with that id."},
                http_status=404,
            ) from exc

    @staticmethod
    def _ensure_not_self(actor, target):
        """Reject self-targeted admin actions.

        Args:
            actor: The authenticated admin performing the action
                (may be ``None`` in tests).
            target: The user instance being acted upon.

        Raises:
            UserAdminServiceError: With ``code="self_action_forbidden"``
                and HTTP 403 if the actor targets their own account.
        """
        if actor is not None and target.pk == actor.pk:
            raise UserAdminServiceError(
                "self_action_forbidden",
                "You cannot perform this action on your own account.",
                http_status=403,
            )

    @staticmethod
    def _ensure_can_manage(actor, target):
        """Refuse to demote or suspend a fellow admin unless the actor
        is a superuser. Suspending another admin via this path is the
        classic privilege-escalation mistake."""
        UserAdminService._ensure_not_self(actor, target)
        if target.role == UserRole.ADMIN and not getattr(actor, "is_superuser", False):
            raise UserAdminServiceError(
                "insufficient_privilege",
                "Only a superuser can manage another admin account.",
                http_status=403,
            )

    @staticmethod
    @transaction.atomic
    def suspend(*, actor, user_id, reason: str | None = None) -> CustomUser:
        """Suspend a user account by setting ``is_active=False``.

        Records an audit entry of action ``user.suspend`` with the actor,
        target user, and reason. Refuses if the actor lacks privilege
        (acting on another admin or on themselves).

        Args:
            actor: The :class:`CustomUser` performing the action (must
                be an admin; superuser required to act on another admin).
            user_id: Primary key of the target user.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            The suspended :class:`CustomUser` instance (refreshed).

        Raises:
            UserAdminServiceError: If the user is not found, the actor
                is the target (self-action), or the actor lacks
                privilege to manage another admin.
        """
        user = UserAdminService.get_user(user_id)
        UserAdminService._ensure_can_manage(actor, user)
        if user.is_active:
            user.is_active = False
            user.save(update_fields=["is_active", "updated_at"])
            AuthService.revoke_sessions(user)
        UserAdminService._audit(actor, "user.suspend", user, reason)
        return user

    @staticmethod
    @transaction.atomic
    def activate(*, actor, user_id, reason: str | None = None) -> CustomUser:
        """Activate a previously suspended user account.

        Sets ``is_active=True`` and records an audit entry of action
        ``user.activate``. Refuses self-action.

        Args:
            actor: The :class:`CustomUser` performing the action.
            user_id: Primary key of the target user.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            The activated :class:`CustomUser` instance (refreshed).

        Raises:
            UserAdminServiceError: If the user is not found, or the
                actor is the target (self-action).
        """
        user = UserAdminService.get_user(user_id)
        UserAdminService._ensure_not_self(actor, user)
        if not user.is_active:
            user.is_active = True
            user.save(update_fields=["is_active", "updated_at"])
        UserAdminService._audit(actor, "user.activate", user, reason)
        return user

    @staticmethod
    @transaction.atomic
    def unlock(*, actor, user_id, reason: str | None = None) -> CustomUser:
        """Clear a user's account lock state.

        Sets ``is_locked=False`` and resets ``failed_login_attempts``
        to 0, then records an audit entry of action ``user.unlock``.
        Refuses self-action.

        Args:
            actor: The :class:`CustomUser` performing the action.
            user_id: Primary key of the target user.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            The unlocked :class:`CustomUser` instance.

        Raises:
            UserAdminServiceError: If the user is not found, or the
                actor is the target (self-action).
        """
        user = UserAdminService.get_user(user_id)
        UserAdminService._ensure_not_self(actor, user)
        user.is_locked = False
        user.failed_login_attempts = 0
        user.save(update_fields=[
            "is_locked", "failed_login_attempts", "updated_at",
        ])
        UserAdminService._audit(actor, "user.unlock", user, reason)
        return user

    @staticmethod
    @transaction.atomic
    def change_role(*, actor, user_id, new_role: str, reason: str | None = None) -> CustomUser:
        """Change a user's role and audit the transition.

        No-ops if the user already has the requested role. Records
        audit metadata ``{"from": previous, "to": new_role}``. Refuses
        self-action and insufficient privilege.

        Args:
            actor: The :class:`CustomUser` performing the action (must
                be an admin; superuser required to act on another admin).
            user_id: Primary key of the target user.
            new_role: New role value; must be one of
                ``{choice.value for choice in UserRole}``.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            The :class:`CustomUser` instance with the updated role.

        Raises:
            UserAdminServiceError: If the user is not found, the
                ``new_role`` value is invalid, the actor is the target
                (self-action), or the actor lacks privilege to manage
                another admin.
        """
        user = UserAdminService.get_user(user_id)
        UserAdminService._ensure_can_manage(actor, user)
        valid = {choice.value for choice in UserRole}
        if new_role not in valid:
            raise UserAdminServiceError(
                "invalid_role",
                "Unknown role: %s" % new_role,
                fields={"role": "Invalid choice."},
                http_status=400,
            )
        previous = user.role
        if previous == new_role:
            return user
        becomes_admin = new_role == UserRole.ADMIN
        if becomes_admin and not getattr(actor, "is_superuser", False):
            raise UserAdminServiceError(
                "insufficient_privilege",
                "Only a superuser can make someone an administrator.",
                http_status=403,
            )
        user.role = new_role
        # ``IsAdmin`` and the Django admin look at these flags, not at the
        # role, so they have to move together.
        user.is_staff = becomes_admin
        if not becomes_admin:
            user.is_superuser = False
        user.save(update_fields=["role", "is_staff", "is_superuser", "updated_at"])
        if new_role == UserRole.VENDOR:
            AuthService.ensure_vendor_profile(user)
        UserAdminService._audit(
            actor, "user.change_role", user, reason,
            metadata={"from": previous, "to": new_role},
        )
        return user

    @staticmethod
    @transaction.atomic
    def soft_delete(*, actor, user_id, reason: str | None = None) -> CustomUser:
        """Soft-delete a user account.

        Calls the model's ``soft_delete`` (marks the row as deleted
        without removing it) and records an audit entry of action
        ``user.soft_delete``. Refuses self-action and insufficient
        privilege.

        Args:
            actor: The :class:`CustomUser` performing the action (must
                be an admin; superuser required to act on another admin).
            user_id: Primary key of the target user.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            The soft-deleted :class:`CustomUser` instance.

        Raises:
            UserAdminServiceError: If the user is not found, the actor
                is the target (self-action), or the actor lacks
                privilege to manage another admin.
        """
        user = UserAdminService.get_user(user_id)
        UserAdminService._ensure_can_manage(actor, user)
        if user.is_active:
            user.soft_delete()
            AuthService.revoke_sessions(user)
        UserAdminService._audit(actor, "user.soft_delete", user, reason)
        return user

    # ------------------------------------------------------------------
    # Hard-delete blocker detection
    # ------------------------------------------------------------------
    # ``CustomUser`` has several ``on_delete=PROTECT`` FKs from other
    # apps (notably ``orders.Order.user``, ``orders.ReturnRequest.customer``
    # and ``reviews.Review.user``) that intentionally refuse to let a
    # user row disappear while history rows still reference it. We
    # surface those as a structured 409 ``user_has_references`` response
    # so the admin panel can show *what* is blocking the delete rather
    # than a generic 500 traceback from ``ProtectedError``.
    @staticmethod
    def _collect_hard_delete_blockers(user: CustomUser) -> list[dict]:
        """Return ``[{model, field, count, label}, ...]`` for the rows that
        would block this user's permanent delete.

        Soft-deleted rows are counted too, because the database constraint
        does not know about soft deletes.
        """
        from apps.orders.models import Order, OrderItem, ReturnRequest
        from apps.products.models import Product
        from apps.reviews.models import Review

        checks = (
            ("Order", "user", Order.all_objects.filter(user=user)),
            ("ReturnRequest", "customer", ReturnRequest.all_objects.filter(customer=user)),
            ("Review", "user", Review.all_objects.filter(user=user)),
            ("Product", "vendor", Product.all_objects.filter(vendor__user=user)),
            ("OrderItem", "vendor", OrderItem.all_objects.filter(vendor__user=user)),
        )
        blockers = []
        for model, field, rows in checks:
            count = rows.count()
            if count:
                blockers.append({
                    "model": model,
                    "field": field,
                    "count": count,
                    "label": f"{count} {model} row{'s' if count != 1 else ''}",
                })
        return blockers

    @staticmethod
    @transaction.atomic
    def hard_delete(*, actor, user_id, reason: str | None = None) -> dict:
        """Permanently remove a user account from the database.

        Distinct from :meth:`soft_delete` -- the row is removed via
        ``Model.delete()`` and *cannot* be recovered. Related
        ``CustomerProfile`` / ``VendorProfile`` rows (CASCADE) and
        ``LoginAttempt`` / ``EmailVerificationCode`` rows also go
        away; ``SearchLog`` and ``approved_by`` references are
        ``SET_NULL`` and survive as ``NULL`` pointers. After this
        call the email becomes available for fresh registrations.

        We snapshot the email + id before ``delete()`` so the audit
        log still has something meaningful to record (the row no
        longer exists after the call).

        ``on_delete=PROTECT`` FKs (notably ``Order`` and ``ReturnRequest``
        from ``apps.orders`` and ``Review`` from ``apps.reviews``) block
        the row from disappearing while history rows reference it --
        those surface as a 409 ``user_has_references`` error carrying a
        ``blockers`` list, so the admin panel can tell the operator
        which related rows must be cleaned up first.

        Args:
            actor: The :class:`CustomUser` performing the action
                (must be an admin; superuser required to act on
                another admin).
            user_id: Primary key of the target user.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            ``{"id": "...", "email": "...", "role": "..."}`` -- the
            snapshot of what was deleted, for the response body.

        Raises:
            UserAdminServiceError: If the user is not found, the
                actor is the target (self-action), the actor lacks
                privilege to manage another admin, or the user still
                has rows that reference it via PROTECT FKs.
        """
        user = UserAdminService.get_user(user_id)
        UserAdminService._ensure_can_manage(actor, user)

        blockers = UserAdminService._collect_hard_delete_blockers(user)
        if blockers:
            # ``fields`` carries the structured payload so the view
            # can serialise it under ``error.fields`` and the admin
            # panel can render a per-blocker list.
            summary = "; ".join(b["label"] for b in blockers)
            raise UserAdminServiceError(
                "user_has_references",
                (
                    "Cannot permanently delete this user while related "
                    f"history rows still reference them: {summary}. "
                    "Remove or reassign those rows first."
                ),
                fields={"blockers": blockers},
                http_status=409,
            )

        snapshot = {
            "id": str(user.pk),
            "email": user.email,
            "role": user.role,
        }
        try:
            user.delete()
        except ProtectedError as exc:
            # Defensive: a ``PROTECT`` FK we did not list above still
            # blocked the delete. Report it in the same shape.
            counts = Counter(type(obj).__name__ for obj in exc.protected_objects)
            live_blockers = [
                {
                    "model": model,
                    "field": "user",
                    "count": count,
                    "label": f"{count} {model} row{'s' if count != 1 else ''}",
                }
                for model, count in counts.items()
            ]
            logger.warning(
                "accounts.hard_delete unexpected ProtectedError user_id=%s offenders=%s",
                user.pk, [b["model"] for b in live_blockers],
            )
            raise UserAdminServiceError(
                "user_has_references",
                (
                    "Cannot permanently delete this user while related "
                    "history rows still reference them. Remove or reassign "
                    "those rows first."
                ),
                fields={"blockers": live_blockers},
                http_status=409,
            ) from exc

        UserAdminService._audit(
            actor, "user.hard_delete", target=snapshot["id"],
            reason=reason, metadata=snapshot,
        )
        return snapshot

    @staticmethod
    def _audit(actor, action: str, target, reason: str | None = None, metadata=None):
        """Record the action in the audit log (best effort, never raises)."""
        log_action(actor=actor, action=action, target=target, reason=reason, metadata=metadata)


class VendorAdminService:
    """Business-logic for admin vendor moderation.

    Per spec §Module 9 (lines 3119-3162): the workflow is::

        PENDING -> APPROVED   (admin approves)
        PENDING -> REJECTED   (admin rejects with a written reason)
        PENDING -> INFO_REQUESTED  (admin asks for more info)

    Approving flips ``approved_at`` + ``approved_by`` and activates the
    vendor account so they can sign in.
    """

    @staticmethod
    def list_vendors(*, status: str | None = None):
        """Return a queryset of :class:`VendorProfile`, optionally filtered by status.

        Uses ``all_objects`` so admins see soft-deleted vendor
        applications too.

        Args:
            status: Optional :class:`VendorStatus` value to filter by.

        Returns:
            A queryset of :class:`VendorProfile` rows ordered by
            ``-created_at``.
        """
        qs = VendorProfile.all_objects.select_related("user").all()
        if status:
            qs = qs.filter(status=status)
        return qs.order_by("-created_at")

    @staticmethod
    def list_pending():
        """Return a queryset of vendors whose status is ``PENDING``.

        Returns:
            A queryset of :class:`VendorProfile` rows with status
            ``PENDING`` ordered by ``-created_at``.
        """
        return VendorAdminService.list_vendors(status=VendorStatus.PENDING)

    @staticmethod
    def get_vendor(vendor_id) -> VendorProfile:
        """Fetch and lock a :class:`VendorProfile`. Call inside a transaction.

        Args:
            vendor_id: Primary key of the target vendor.

        Returns:
            The :class:`VendorProfile` row with the related user
            joined.

        Raises:
            VendorAdminServiceError: If no vendor with ``vendor_id``
                exists (``code='not_found'``, ``http_status=404``).
        """
        try:
            # ``of=("self",)``: lock the application, not the joined user.
            return (
                VendorProfile.all_objects
                .select_for_update(of=("self",))
                .select_related("user")
                .get(pk=vendor_id)
            )
        except VendorProfile.DoesNotExist as exc:
            raise VendorAdminServiceError(
                "not_found",
                "Vendor application not found.",
                fields={"vendor_id": "No vendor with that id."},
                http_status=404,
            ) from exc

    @staticmethod
    def _notify(vendor: VendorProfile) -> None:
        """Email the vendor about the decision once it is committed."""
        from apps.accounts.tasks import notify_vendor_decision

        enqueue(notify_vendor_decision, vendor.pk, vendor.status, vendor.rejection_reason)

    @staticmethod
    @transaction.atomic
    def approve(*, actor, vendor_id, reason: str | None = None) -> VendorProfile:
        """Approve a vendor application and activate the underlying user.

        Flips ``status`` to ``APPROVED``, sets ``approved_at`` to now,
        sets ``approved_by`` to ``actor``, clears ``rejection_reason``,
        and activates the linked :class:`CustomUser` so they can sign
        in. Also flips ``user.is_verified=True`` because vendors never
        go through the customer OTP sign-up flow -- admin approval IS
        the verification step for them, otherwise the email-verified
        gate would 403 them at login. Records an audit entry of action
        ``vendor.approve``. No-ops when the vendor is already ``APPROVED``.

        Args:
            actor: The :class:`CustomUser` performing the action.
            vendor_id: Primary key of the target vendor.
            reason: Optional free-text justification recorded in the
                audit log.

        Returns:
            The approved :class:`VendorProfile` instance (refreshed).

        Raises:
            VendorAdminServiceError: If the vendor is not found, or if
                the vendor's current status is ``REJECTED`` (a
                rejected vendor must re-submit).
        """
        vendor = VendorAdminService.get_vendor(vendor_id)
        if vendor.status == VendorStatus.APPROVED:
            return vendor
        if vendor.status == VendorStatus.REJECTED:
            raise VendorAdminServiceError(
                "invalid_status",
                "A rejected vendor must re-submit before being approved again.",
                http_status=400,
            )
        vendor.status = VendorStatus.APPROVED
        vendor.approved_at = timezone.now()
        vendor.approved_by = actor
        vendor.rejection_reason = ""
        vendor.save(update_fields=[
            "status", "approved_at", "approved_by",
            "rejection_reason", "updated_at",
        ])
        # Activate the underlying user so the vendor can sign in.
        # Vendors never go through the customer OTP sign-up flow, so
        # the admin's approval is what flips their ``is_verified``
        # bit -- otherwise the email_verified gate (Module 1 hardening)
        # would 403 them at login even though they were approved.
        user = vendor.user
        update_fields = []
        if not user.is_active:
            user.is_active = True
            update_fields.append("is_active")
        if not user.is_verified:
            user.is_verified = True
            update_fields.append("is_verified")
        if update_fields:
            update_fields.append("updated_at")
            user.save(update_fields=update_fields)
        UserAdminService._audit(
            actor, "vendor.approve", vendor, reason,
        )
        VendorAdminService._notify(vendor)
        return vendor

    @staticmethod
    @transaction.atomic
    def reject(*, actor, vendor_id, reason: str | None = None) -> VendorProfile:
        """Reject a vendor application with a written reason.

        Flips ``status`` to ``REJECTED``, stores the trimmed reason in
        ``rejection_reason``, and clears ``approved_at``/``approved_by``.
        Records an audit entry of action ``vendor.reject``. No-ops when
        the vendor is already ``REJECTED``.

        Args:
            actor: The :class:`CustomUser` performing the action.
            vendor_id: Primary key of the target vendor.
            reason: Required free-text rejection reason. Must be a
                non-blank string.

        Returns:
            The rejected :class:`VendorProfile` instance (refreshed).

        Raises:
            VendorAdminServiceError: If the vendor is not found, or if
                ``reason`` is missing/blank
                (``code='reason_required'``, ``http_status=400``).
        """
        vendor = VendorAdminService.get_vendor(vendor_id)
        if not reason or not reason.strip():
            raise VendorAdminServiceError(
                "reason_required",
                "A rejection reason is required.",
                fields={"reason": "This field is required."},
                http_status=400,
            )
        if vendor.status == VendorStatus.REJECTED:
            return vendor
        vendor.status = VendorStatus.REJECTED
        vendor.rejection_reason = reason.strip()
        vendor.approved_at = None
        vendor.approved_by = None
        vendor.save(update_fields=[
            "status", "rejection_reason",
            "approved_at", "approved_by", "updated_at",
        ])
        UserAdminService._audit(
            actor, "vendor.reject", vendor, reason,
        )
        VendorAdminService._notify(vendor)
        return vendor

    @staticmethod
    @transaction.atomic
    def request_info(*, actor, vendor_id, message: str | None = None) -> VendorProfile:
        """Request more information from a pending vendor.

        Flips ``status`` to ``INFO_REQUESTED`` and stores the message
        in ``rejection_reason``. Records an audit entry of action
        ``vendor.request_info``.

        Args:
            actor: The :class:`CustomUser` performing the action.
            vendor_id: Primary key of the target vendor.
            message: Required free-text message to send to the vendor.
                Must be a non-blank string.

        Returns:
            The :class:`VendorProfile` instance with status
            ``INFO_REQUESTED``.

        Raises:
            VendorAdminServiceError: If the vendor is not found, the
                ``message`` is missing/blank
                (``code='message_required'``), or the vendor is already
                ``APPROVED`` (``code='invalid_status'``).
        """
        vendor = VendorAdminService.get_vendor(vendor_id)
        if not message or not message.strip():
            raise VendorAdminServiceError(
                "message_required",
                "An info-request message is required.",
                fields={"message": "This field is required."},
                http_status=400,
            )
        if vendor.status == VendorStatus.APPROVED:
            raise VendorAdminServiceError(
                "invalid_status",
                "Cannot request info from an already-approved vendor.",
                http_status=400,
            )
        vendor.status = VendorStatus.INFO_REQUESTED
        vendor.rejection_reason = message.strip()
        vendor.save(update_fields=[
            "status", "rejection_reason", "updated_at",
        ])
        UserAdminService._audit(
            actor, "vendor.request_info", vendor, message,
        )
        VendorAdminService._notify(vendor)
        return vendor
