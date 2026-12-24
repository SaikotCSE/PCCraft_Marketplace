"""Auth views for Module 1.

Per spec: *"all views call services only -- no logic in views"*.
Every view delegates business work to ``apps.accounts.services.AuthService``
and returns the project-wide ``APIResponse`` envelope.

Endpoints
---------
* ``POST   /api/v1/auth/register/customer/``   ``CustomerRegisterView``
* ``POST   /api/v1/auth/register/vendor/``     ``VendorRegisterView``
* ``POST   /api/v1/auth/login/``               ``LoginView``
* ``POST   /api/v1/auth/logout/``              ``LogoutView``
* ``POST   /api/v1/auth/token/refresh/``       ``TokenRefreshView``
* ``POST   /api/v1/auth/password/reset/``      ``PasswordResetRequestView``
* ``POST   /api/v1/auth/password/reset/confirm/`` ``PasswordResetConfirmView``
* ``POST   /api/v1/auth/verify-email/``        ``VerifyEmailView``
* ``POST   /api/v1/auth/resend-otp/``          ``ResendOTPView``
* ``GET    /api/v1/auth/profile/``             ``ProfileView``
* ``PATCH  /api/v1/auth/profile/``             ``ProfileView``
* ``PATCH  /api/v1/auth/vendor/documents/``    ``VendorDocumentUploadView``
"""
from __future__ import annotations

import logging
from typing import Any

from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from django.http import Http404
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts import session_cookie
from apps.accounts.models import CustomUser, UserRole, VendorProfile, VendorStatus
from apps.accounts.serializers import (
    AdminUserRoleChangeSerializer,
    AdminUserSerializer,
    AdminVendorApplicationSerializer,
    AdminVendorRejectSerializer,
    ChangePasswordSerializer,
    CustomerRegisterSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PublicStoreSerializer,
    RequestOTPResendSerializer,
    UserProfileSerializer,
    VendorDocumentUploadSerializer,
    VendorProfileSerializer,
    VendorRegisterSerializer,
    VerifyOTPSerializer,
)
from apps.accounts.services import (
    AuthService,
    AuthServiceError,
    UserAdminService,
    UserAdminServiceError,
    VendorAdminService,
    VendorAdminServiceError,
)
from apps.accounts.tasks import notify_admins_new_vendor
from apps.common.jobs import enqueue
from apps.common.pagination import StandardResultsPagination
from apps.common.permissions import IsAdmin, IsVendor
from apps.common.request import client_ip
from apps.common.response import api_response
from apps.common.security import (
    AccountLockoutPolicy,
    LoginRateThrottle,
    OTPSendRateThrottle,
    OTPVerifyRateThrottle,
    PasswordResetRateThrottle,
    RegisterRateThrottle,
    SecurityService,
)

logger = logging.getLogger(__name__)
User = get_user_model()


def _bad_request(code: str, message: str, fields: dict | None = None, status_code: int = 400) -> Response:
    """Build a typed error envelope."""
    error: dict[str, Any] = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    return api_response(status=status_code, error=error)


_AUTH_ERROR_STATUS = {
    "unauthenticated": status.HTTP_401_UNAUTHORIZED,
    "invalid_token": status.HTTP_401_UNAUTHORIZED,
    "missing_token": status.HTTP_401_UNAUTHORIZED,
    "account_disabled": status.HTTP_401_UNAUTHORIZED,
    "role_mismatch": status.HTTP_403_FORBIDDEN,
    "email_not_verified": status.HTTP_403_FORBIDDEN,
    "resend_too_soon": status.HTTP_429_TOO_MANY_REQUESTS,
}


def _signed_in(tokens: dict[str, str], **data: Any) -> Response:
    """Hand out a new session: in the body, and as a cookie for browsers."""
    response = api_response(data={**data, **tokens})
    session_cookie.write(response, tokens["refresh"])
    return response


def _service_error_to_response(exc: AuthServiceError) -> Response:
    """Translate an ``AuthServiceError`` into our envelope."""
    status_code = _AUTH_ERROR_STATUS.get(exc.code, status.HTTP_400_BAD_REQUEST)
    return _bad_request(exc.code, exc.message, fields=exc.fields or None, status_code=status_code)


def _admin_error_to_response(exc: UserAdminServiceError) -> Response:
    """Translate a ``UserAdminServiceError`` into our envelope."""
    if exc.code in {"self_action_forbidden", "insufficient_privilege"}:
        status_code = status.HTTP_403_FORBIDDEN
    elif exc.code == "not_found":
        status_code = status.HTTP_404_NOT_FOUND
    elif exc.code == "user_has_references":
        # The pre-flight blocker check raised a structured 409 so the
        # admin panel can render per-blocker detail instead of a bare
        # 500 traceback from Django's ProtectedError.
        status_code = status.HTTP_409_CONFLICT
    else:
        status_code = status.HTTP_400_BAD_REQUEST
    return _bad_request(exc.code, exc.message, fields=exc.fields or None, status_code=status_code)


# ====================================================================
# Customer + Vendor registration
# ====================================================================
class CustomerRegisterView(APIView):
    """``POST /api/v1/auth/register/customer/`` -- public."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser, FormParser, MultiPartParser]
    serializer_class = CustomerRegisterSerializer
    throttle_classes = [RegisterRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )
        try:
            user, _profile = AuthService.register_customer(serializer.validated_data)
        except AuthServiceError as exc:
            return _service_error_to_response(exc)
        body = UserProfileSerializer(user).data
        logger.info(
            "views.customer_register ok user_id=%s requires_verification=%s",
            user.pk,
            not user.is_verified,
        )
        # The OTP issued during register must be consumed before login.
        # ``requires_verification`` lets the frontend decide whether to
        # route to the standard "please sign in" page or flip into the
        # in-line verify-OTP step.
        return api_response(
            data={
                "user": body,
                "requires_verification": not user.is_verified,
                "email": user.email,
                "message": (
                    "Account created. Check your email for a 6-digit "
                    "verification code."
                    if not user.is_verified
                    else "Account created. Please sign in."
                ),
            },
            status=status.HTTP_201_CREATED,
        )


class VendorRegisterView(APIView):
    """``POST /api/v1/auth/register/vendor/`` -- public, multipart."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    serializer_class = VendorRegisterSerializer
    throttle_classes = [RegisterRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )
        files = {k: request.FILES[k] for k in ("trade_license_doc", "nid_doc") if k in request.FILES}
        try:
            user, profile = AuthService.register_vendor(serializer.validated_data, files)
        except AuthServiceError as exc:
            return _service_error_to_response(exc)
        body = {
            "user": UserProfileSerializer(user, context={"request": request}).data,
            "vendor": VendorProfileSerializer(profile, context={"request": request}).data,
            "message": (
                "Application submitted. Your account is pending review; "
                "you'll receive an email once approved."
            ),
        }
        logger.info(
            "views.vendor_register ok user_id=%s profile_id=%s", user.pk, profile.pk
        )
        return api_response(data=body, status=status.HTTP_201_CREATED)


# ====================================================================
# Email verification (OTP) — Module 1 hardening
# ====================================================================
class VerifyEmailView(APIView):
    """``POST /api/v1/auth/verify-email/`` -- public.

    Body: ``{"email": "...", "code": "123456"}``.

    Success returns ``{access, refresh, user}`` mirroring the login
    envelope so the frontend can simply reuse its ``useAuthStore.setAuth``
    flow after a successful verify -- no second round-trip required.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]  # see session_cookie
    serializer_class = VerifyOTPSerializer
    throttle_classes = [OTPVerifyRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )
        try:
            user, tokens = AuthService.verify_email(
                email=serializer.validated_data["email"],
                code=serializer.validated_data["code"],
                ip_address=client_ip(request),
            )
        except AuthServiceError as exc:
            return _service_error_to_response(exc)

        logger.info(
            "views.verify_email ok user_id=%s role=%s", user.pk, user.role
        )
        return _signed_in(tokens, user=UserProfileSerializer(user).data)


class ResendOTPView(APIView):
    """``POST /api/v1/auth/resend-otp/`` -- public.

    Body: ``{"email": "..."}``.

    Always returns 200 with a generic success message -- we intentionally
    do NOT disclose whether the email exists / is already verified, so
    the endpoint can be safely hit by anyone. Real success/failure
    conditions are written to the server log for the admin queue.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser, FormParser]
    serializer_class = RequestOTPResendSerializer
    throttle_classes = [OTPSendRateThrottle]

    GENERIC_OK_BODY = {
        "message": (
            "If that email matches an unverified account, a new "
            "verification code is on its way."
        ),
    }

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )
        try:
            AuthService.resend_verification_code(
                email=serializer.validated_data["email"],
            )
        except AuthServiceError as exc:
            # Hide "not_found" behind the same generic 200 so callers
            # cannot enumerate accounts.
            # Genuine validation errors still propagate to keep the
            # "resend_too_soon" message visible to the user.
            if exc.code == "not_found":
                logger.info(
                    "views.resend_otp silenced code=%s email=%s",
                    exc.code,
                    serializer.validated_data["email"],
                )
                return api_response(
                    data=self.GENERIC_OK_BODY,
                    status=status.HTTP_200_OK,
                )
            return _service_error_to_response(exc)
        logger.info(
            "views.resend_otp ok email=%s",
            serializer.validated_data["email"],
        )
        return api_response(data=self.GENERIC_OK_BODY, status=status.HTTP_200_OK)


# ====================================================================
# Login / Logout / Refresh
# ====================================================================
class LoginView(APIView):
    """``POST /api/v1/auth/login/`` -- public, role-aware.

    On success returns ``{access, refresh, user}`` so the frontend's
    ``useAuthStore.setAuth`` can be called directly.

    Every attempt leaves a ``LoginAttempt`` row. Wrong passwords count
    towards the lockout (5 failures lock the account for 15 minutes);
    attempts while locked don't, or an attacker could keep the lock alive
    forever. Neither do attempts where the password was right.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]  # see session_cookie
    serializer_class = LoginSerializer
    throttle_classes = [LoginRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )
        email = serializer.validated_data["email"].strip().lower()
        candidate = User.all_objects.filter(email__iexact=email).first()

        # Checked first, so a locked account never gets its password tested.
        if AccountLockoutPolicy.is_locked(candidate):
            SecurityService.record_login_attempt(
                email=email,
                request=request,
                success=False,
                failure_reason="account_locked",
            )
            return _bad_request(
                "account_locked",
                "This account is temporarily locked due to repeated "
                "failed login attempts. Please try again in a few minutes.",
                status_code=status.HTTP_423_LOCKED,
            )

        try:
            user = AuthService.authenticate_login(
                email, serializer.validated_data["password"], serializer.validated_data["role"],
            )
        except AuthServiceError as exc:
            wrong_password = exc.code == "unauthenticated"
            SecurityService.record_login_attempt(
                email=email,
                request=request,
                success=False,
                failure_reason="bad_credentials" if wrong_password else exc.code,
                user=candidate if wrong_password else None,
            )
            return _service_error_to_response(exc)

        tokens = AuthService.issue_tokens(user)
        SecurityService.record_login_attempt(
            email=email, request=request, success=True, user=user,
        )
        logger.info("views.login ok user_id=%s role=%s", user.pk, user.role)
        return _signed_in(
            tokens, user=UserProfileSerializer(user, context={"request": request}).data,
        )


class LogoutView(APIView):
    """``POST /api/v1/auth/logout/`` -- end the session of the refresh token.

    The token comes from the body or the cookie. Holding it is proof enough:
    asking for a valid access token as well would make logging out fail after
    15 idle minutes and leave the refresh token usable. A session that is
    over already is no error.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]  # see session_cookie

    def post(self, request: Request) -> Response:
        AuthService.end_session(request.data.get("refresh") or session_cookie.read(request))
        response = api_response(data={"message": "Signed out."})
        session_cookie.clear(response)
        return response


class ChangePasswordView(APIView):
    """``POST /api/v1/auth/change-password/`` -- authenticated.

    Body: ``{current_password, new_password, confirm_new_password}``.
    Every other device is signed out. The response carries a fresh token
    pair so the caller stays signed in.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = ChangePasswordSerializer(
            data=request.data, context={"request": request}
        )
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )

        user = request.user
        AuthService.set_password(user, serializer.validated_data["new_password"])
        logger.info("views.change_password ok user_id=%s role=%s", user.pk, user.role)
        return _signed_in(
            AuthService.issue_tokens(user), message="Password updated successfully.",
        )


class PasswordResetRequestView(APIView):
    """``POST /api/v1/auth/password/reset/`` -- public.

    Body: ``{"email": "..."}``. Always answers 200 with the same message,
    whether or not the account exists.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    serializer_class = RequestOTPResendSerializer
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        AuthService.request_password_reset(email=serializer.validated_data["email"])
        return api_response(
            data={
                "message": (
                    "If that email has an account, a 6-digit reset code is on its way."
                ),
            },
        )


class PasswordResetConfirmView(APIView):
    """``POST /api/v1/auth/password/reset/confirm/`` -- public.

    Body: ``{email, code, new_password, confirm_new_password}``.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    serializer_class = PasswordResetConfirmSerializer
    throttle_classes = [OTPVerifyRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            AuthService.reset_password(
                email=data["email"],
                code=data["code"],
                new_password=data["new_password"],
                ip_address=client_ip(request),
            )
        except AuthServiceError as exc:
            return _service_error_to_response(exc)
        return api_response(data={"message": "Password updated. You can sign in now."})


class TokenRefreshView(APIView):
    """``POST /api/v1/auth/token/refresh/`` -- public.

    Takes the refresh token from the body or from the cookie, and hands the
    new one out the same way: a script must not get hold of the cookie's
    token by asking for a new one.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]  # see session_cookie

    def post(self, request: Request) -> Response:
        from_body = request.data.get("refresh")
        token = from_body or session_cookie.read(request)
        if not token:
            return _bad_request("missing_token", "Refresh token is required.")
        try:
            user, tokens = AuthService.refresh_session(str(token))
        except AuthServiceError as exc:
            response = _service_error_to_response(exc)
            if not from_body:
                session_cookie.clear(response)
            return response

        profile = UserProfileSerializer(user, context={"request": request}).data
        if from_body:
            return api_response(data={**tokens, "user": profile})
        response = api_response(data={"access": tokens["access"], "user": profile})
        session_cookie.write(response, tokens["refresh"])
        return response


# ====================================================================
# Profile
# ====================================================================
class ProfileView(APIView):
    """``GET / PATCH /api/v1/auth/profile/``.

    Routes to the role-appropriate serializer on PATCH:
    * CUSTOMER → UserProfileSerializer (User fields)
    * VENDOR   → VendorProfileSerializer (store + business fields)
    * ADMIN    → UserProfileSerializer (admin profile edits are minimal)
    """

    permission_classes = [IsAuthenticated]

    def _payload(self, request: Request) -> dict:
        """Build the profile body for the caller's role.

        Vendors get their store fields merged with the account fields, so
        role and verification gates in the frontend never go stale. ``id``
        stays the *user* id for every role; the store's is ``vendor_id``.
        """
        context = {"request": request}
        data = dict(UserProfileSerializer(request.user, context=context).data)
        if request.user.role == UserRole.VENDOR:
            profile = AuthService.ensure_vendor_profile(request.user)
            store = dict(VendorProfileSerializer(profile, context=context).data)
            data = {**data, **store, "id": data["id"], "vendor_id": store["id"]}
        return data

    def get(self, request: Request) -> Response:
        return api_response(data=self._payload(request))

    def patch(self, request: Request) -> Response:
        user = request.user
        context = {"request": request}
        if user.role == UserRole.VENDOR:
            profile = AuthService.ensure_vendor_profile(user)
            serializer = VendorProfileSerializer(
                profile, data=request.data, partial=True, context=context,
            )
        else:
            serializer = UserProfileSerializer(
                user, data=request.data, partial=True, context=context,
            )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        logger.info("views.profile_patch ok user_id=%s role=%s", user.pk, user.role)
        return api_response(data=self._payload(request))


# ====================================================================
# Public storefront
# ====================================================================
class PublicStoreView(APIView):
    """``GET /api/v1/vendors/<store_slug>/`` -- an approved vendor's store."""

    permission_classes = [AllowAny]

    def get(self, request: Request, store_slug: str) -> Response:
        store = (
            VendorProfile.public()
            .filter(store_slug=store_slug)
            .annotate(
                product_count=Count(
                    "products", filter=Q(products__status="ACTIVE", products__is_active=True),
                ),
            )
            .first()
        )
        if store is None:
            raise Http404
        return api_response(data=PublicStoreSerializer(store, context={"request": request}).data)


# ====================================================================
# Vendor document resubmission
# ====================================================================
class VendorDocumentUploadView(APIView):
    """``PATCH /api/v1/auth/vendor/documents/`` -- vendor only."""

    permission_classes = [IsAuthenticated, IsVendor]
    parser_classes = [MultiPartParser, FormParser]

    def patch(self, request: Request) -> Response:
        serializer = VendorDocumentUploadSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more documents failed validation.",
                fields=serializer.errors,
            )
        profile = AuthService.ensure_vendor_profile(request.user)
        updated_fields: list[str] = []
        for field in ("trade_license_doc", "nid_doc"):
            if field in serializer.validated_data:
                setattr(profile, field, serializer.validated_data[field])
                updated_fields.append(field)
        # Reset status back to PENDING on resubmission so staff re-review.
        if profile.status in {VendorStatus.REJECTED, VendorStatus.INFO_REQUESTED}:
            profile.status = VendorStatus.PENDING
            profile.rejection_reason = ""
            updated_fields += ["status", "rejection_reason"]
        profile.save(update_fields=[*updated_fields, "updated_at"])
        if "status" in updated_fields:
            enqueue(notify_admins_new_vendor, profile.pk)
        logger.info(
            "views.vendor_documents_upload ok profile_id=%s fields=%s",
            profile.pk,
            updated_fields,
        )
        return api_response(
            data=VendorProfileSerializer(profile, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

# ====================================================================
# Module 9 — Admin user management
# ====================================================================
class AdminUserListView(APIView):
    """``GET /api/v1/admin/users/`` -- filtered, paginated user list.

    Query params: ``search``, ``role``, ``status``, ``page``,
    ``page_size``. ``status`` accepts ``active`` / ``inactive`` / ``locked``.
    """

    permission_classes = [IsAuthenticated, IsAdmin]
    pagination_class = StandardResultsPagination

    def get(self, request: Request) -> Response:
        users = UserAdminService.list_users(
            search=request.query_params.get("search", ""),
            role=request.query_params.get("role", ""),
            status=request.query_params.get("status", ""),
        )
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(users, request, view=self)
        data = AdminUserSerializer(page, many=True).data
        return paginator.get_paginated_response(data)


class _UserAdminActionView(APIView):
    """Shared base -- every admin user action goes through ``IsAdmin``."""

    permission_classes = [IsAuthenticated, IsAdmin]

def _resolve_or_404(user_id: str) -> tuple[CustomUser | None, Response | None]:
    """Look up the target user; return ``(None, response)`` on 404."""
    try:
        return UserAdminService.get_user(user_id), None
    except UserAdminServiceError as exc:
        return None, _admin_error_to_response(exc)


class AdminUserSuspendView(_UserAdminActionView):
    """``PATCH /api/v1/admin/users/{id}/suspend/`` body ``{"reason": "..."}``"""

    def patch(self, request: Request, user_id: str) -> Response:
        target, err = _resolve_or_404(user_id)
        if err is not None:
            return err
        try:
            target = UserAdminService.suspend(
                actor=request.user,
                user_id=target.pk,
                reason=(request.data or {}).get("reason"),
            )
        except UserAdminServiceError as exc:
            return _admin_error_to_response(exc)
        return api_response(
            data=AdminUserSerializer(target).data,
            message="User suspended.",
        )


class AdminUserActivateView(_UserAdminActionView):
    """``PATCH /api/v1/admin/users/{id}/activate/``"""

    def patch(self, request: Request, user_id: str) -> Response:
        target, err = _resolve_or_404(user_id)
        if err is not None:
            return err
        try:
            target = UserAdminService.activate(
                actor=request.user,
                user_id=target.pk,
                reason=(request.data or {}).get("reason"),
            )
        except UserAdminServiceError as exc:
            return _admin_error_to_response(exc)
        return api_response(
            data=AdminUserSerializer(target).data,
            message="User activated.",
        )


class AdminUserChangeRoleView(_UserAdminActionView):
    """``PATCH /api/v1/admin/users/{id}/change-role/`` body ``{"role": "vendor"}``"""

    def patch(self, request: Request, user_id: str) -> Response:
        serializer = AdminUserRoleChangeSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                fields=serializer.errors,
            )
        target, err = _resolve_or_404(user_id)
        if err is not None:
            return err
        try:
            target = UserAdminService.change_role(
                actor=request.user,
                user_id=target.pk,
                new_role=serializer.validated_data["role"],
                reason=(request.data or {}).get("reason"),
            )
        except UserAdminServiceError as exc:
            return _admin_error_to_response(exc)
        return api_response(
            data=AdminUserSerializer(target).data,
            message="Role updated.",
        )


class AdminUserUnlockView(_UserAdminActionView):
    """``PATCH /api/v1/admin/users/{id}/unlock/`` -- clears lockout state"""

    def patch(self, request: Request, user_id: str) -> Response:
        target, err = _resolve_or_404(user_id)
        if err is not None:
            return err
        try:
            target = UserAdminService.unlock(
                actor=request.user,
                user_id=target.pk,
                reason=(request.data or {}).get("reason"),
            )
        except UserAdminServiceError as exc:
            return _admin_error_to_response(exc)
        return api_response(
            data=AdminUserSerializer(target).data,
            message="Account unlocked.",
        )


class AdminUserDeleteView(_UserAdminActionView):
    """``DELETE /api/v1/admin/users/{id}/`` -- soft-delete only"""

    def delete(self, request: Request, user_id: str) -> Response:
        target, err = _resolve_or_404(user_id)
        if err is not None:
            return err
        try:
            target = UserAdminService.soft_delete(
                actor=request.user,
                user_id=target.pk,
                reason=(request.data or {}).get("reason"),
            )
        except UserAdminServiceError as exc:
            return _admin_error_to_response(exc)
        return api_response(
            data=AdminUserSerializer(target).data,
            message="User deactivated.",
        )


class AdminUserHardDeleteView(_UserAdminActionView):
    """``DELETE /api/v1/admin/users/{id}/hard-delete/`` -- permanent removal.

    Distinct from :class:`AdminUserDeleteView` -- the row is removed
    from the database and the email becomes available for fresh
    registrations. Body (optional): ``{"reason": "..."}`` recorded in
    the audit log. Frontend is expected to confirm via a typed-string
    dialog before calling this endpoint.
    """

    def delete(self, request: Request, user_id: str) -> Response:
        target, err = _resolve_or_404(user_id)
        if err is not None:
            return err
        try:
            snapshot = UserAdminService.hard_delete(
                actor=request.user,
                user_id=target.pk,
                reason=(request.data or {}).get("reason"),
            )
        except UserAdminServiceError as exc:
            return _admin_error_to_response(exc)
        return api_response(
            data=snapshot,
            message="User permanently deleted.",
        )


# ====================================================================
# Module 9 — admin vendor approval queue
# ====================================================================
def _vendor_error_to_response(exc: VendorAdminServiceError) -> Response:
    """Map a :class:`VendorAdminServiceError` to the standard envelope."""
    return _bad_request(
        code=exc.code,
        message=exc.message,
        fields=exc.fields or None,
        status_code=exc.http_status,
    )


class AdminVendorListView(APIView):
    """``GET /api/v1/admin/vendors/`` -- paginated application list."""

    permission_classes = (IsAuthenticated, IsAdmin)
    pagination_class = StandardResultsPagination

    def get(self, request: Request) -> Response:
        status_filter = request.query_params.get("status", "")
        if status_filter and status_filter not in VendorStatus.values:
            return _bad_request(
                code="validation_error",
                message=f"Unknown status '{status_filter}'. "
                f"Allowed: {', '.join(VendorStatus.values)}.",
                fields={"status": "Invalid value."},
            )
        vendors = VendorAdminService.list_vendors(status=status_filter)
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(vendors, request, view=self)
        serializer = AdminVendorApplicationSerializer(
            page if page is not None else vendors,
            many=True,
            context={"request": request},
        )
        if page is not None:
            return paginator.get_paginated_response(serializer.data)
        return api_response(data=serializer.data)


class AdminVendorPendingView(APIView):
    """``GET /api/v1/admin/vendors/pending/`` -- PENDING applications.

    Convenience endpoint consumed by ``adminService.pendingVendors()``
    on the frontend. Mirrors :class:`AdminVendorListView` with a
    fixed ``status=PENDING`` filter.
    """

    permission_classes = (IsAuthenticated, IsAdmin)
    pagination_class = StandardResultsPagination

    def get(self, request: Request) -> Response:
        vendors = VendorAdminService.list_vendors(status=VendorStatus.PENDING)
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(vendors, request, view=self)
        serializer = AdminVendorApplicationSerializer(
            page if page is not None else vendors,
            many=True,
            context={"request": request},
        )
        if page is not None:
            return paginator.get_paginated_response(serializer.data)
        return api_response(data=serializer.data)


class AdminVendorDetailView(APIView):
    """``GET /api/v1/admin/vendors/{id}/`` -- one application."""

    permission_classes = (IsAuthenticated, IsAdmin)

    def get(self, request: Request, vendor_id: int) -> Response:
        vendor = VendorAdminService.list_vendors().filter(pk=vendor_id).first()
        if vendor is None:
            raise Http404
        return api_response(
            data=AdminVendorApplicationSerializer(vendor, context={"request": request}).data,
        )


class AdminVendorApproveView(APIView):
    """``PATCH /api/v1/admin/vendors/{id}/approve/``."""

    permission_classes = (IsAuthenticated, IsAdmin)

    def patch(self, request: Request, vendor_id: str) -> Response:
        try:
            vendor = VendorAdminService.approve(
                actor=request.user, vendor_id=vendor_id
            )
        except VendorAdminServiceError as exc:
            return _vendor_error_to_response(exc)
        return api_response(
            data=AdminVendorApplicationSerializer(vendor, context={"request": request}).data,
            message="Vendor approved.",
        )


class AdminVendorRejectView(APIView):
    """``PATCH /api/v1/admin/vendors/{id}/reject/`` -- body ``{reason}``."""

    permission_classes = (IsAuthenticated, IsAdmin)
    parser_classes = (JSONParser, FormParser)

    def patch(self, request: Request, vendor_id: str) -> Response:
        serializer = AdminVendorRejectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            vendor = VendorAdminService.reject(
                actor=request.user,
                vendor_id=vendor_id,
                reason=serializer.validated_data["reason"],
            )
        except VendorAdminServiceError as exc:
            return _vendor_error_to_response(exc)
        return api_response(
            data=AdminVendorApplicationSerializer(vendor, context={"request": request}).data,
            message="Vendor rejected.",
        )


class AdminVendorRequestInfoView(APIView):
    """``PATCH /api/v1/admin/vendors/{id}/request-info/`` -- body ``{message}``."""

    permission_classes = (IsAuthenticated, IsAdmin)
    parser_classes = (JSONParser, FormParser)

    def patch(self, request: Request, vendor_id: str) -> Response:
        message = (request.data or {}).get("message", "")
        try:
            vendor = VendorAdminService.request_info(
                actor=request.user,
                vendor_id=vendor_id,
                message=message,
            )
        except VendorAdminServiceError as exc:
            return _vendor_error_to_response(exc)
        return api_response(
            data=AdminVendorApplicationSerializer(vendor, context={"request": request}).data,
            message="Info request sent.",
        )
