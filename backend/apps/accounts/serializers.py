"""Auth serializers — full implementations per spec §Module 1.

Serializers
-----------
* ``CustomerRegisterSerializer``  -- validates phone regex, password match,
  age ≥ 13 if DOB provided. Used by ``CustomerRegisterView``.
* ``VendorRegisterSerializer``    -- validates document MIME types using
  ``FileMimeTypeValidator`` (already on the model fields, this serializer
  adds cross-field + business-address structure checks).
* ``LoginSerializer``             -- email + password + role. Checks the
  shape only; ``AuthService.authenticate_login`` checks the credentials.
* ``UserProfileSerializer``       -- readable + writable fields for
  profile update (name, phone, DOB, gender, avatar).
* ``VendorProfileSerializer``     -- includes ``status`` (read-only),
  rejection reason (read-only), and store fields (read-write). Linked to
  via ``ProfileView`` for vendors.
* ``TokenResponseSerializer``     -- wraps ``{access, refresh, user}`` so
  the response shape matches what the frontend's ``useAuthStore`` reads.
"""
from __future__ import annotations

from datetime import date

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Sum
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from apps.accounts.models import (
    BusinessType,
    CustomUser,
    Gender,
    UserRole,
    VendorProfile,
)
from apps.common.fields import ClearableImageField
from apps.common.validators import (
    BDPhoneValidator,
    FileMimeTypeValidator,
    ImageValidator,
)

User = get_user_model()


# ====================================================================
# Shared helpers
# ====================================================================
# Plain serializers don't pick up the validators declared on the model.
_KYC_VALIDATORS = [
    FileMimeTypeValidator(allowed_mime=["image/", "application/pdf"], max_size_mb=5),
]


def _validate_age_13(dob: date | None) -> None:
    """Raise ``serializers.ValidationError`` if the DOB implies age < 13."""
    if dob is None:
        return
    today = date.today()
    if dob > today:
        raise serializers.ValidationError(
            _("Date of birth cannot be in the future."),
            code="future_dob",
        )
    age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    if age < 13:
        raise serializers.ValidationError(
            _("You must be at least 13 years old to register."),
            code="underage",
        )


# ====================================================================
# Login
# ====================================================================
class LoginSerializer(serializers.Serializer):
    """Email + password + the portal the user picked on the login page."""

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    role = serializers.ChoiceField(choices=UserRole.choices)


# ====================================================================
# Customer registration
# ====================================================================
class CustomerRegisterSerializer(serializers.Serializer):
    """Customer sign-up body.

    Mirrors the spec's customer registration field list (full_name,
    email, phone, password, confirm_password, date_of_birth, gender,
    avatar, accept_terms).
    """

    full_name = serializers.CharField(max_length=150, trim_whitespace=True)
    email = serializers.EmailField()
    phone = serializers.CharField(
        max_length=20,
        validators=[BDPhoneValidator()],
    )
    password = serializers.CharField(write_only=True, trim_whitespace=False, min_length=8)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)
    date_of_birth = serializers.DateField(required=False, allow_null=True)
    gender = serializers.ChoiceField(
        choices=Gender.choices,
        required=False,
        allow_blank=True,
        default="",
    )
    avatar = serializers.ImageField(
        required=False, allow_null=True, validators=[ImageValidator(max_size_mb=5)],
    )
    accept_terms = serializers.BooleanField()

    def validate_email(self, value: str) -> str:
        email = value.strip().lower()
        # An unfinished sign-up may be submitted again; the service layer
        # then replaces its password and issues a new code.
        existing = User.all_objects.filter(email__iexact=email).first()
        if existing is not None and not existing.can_restart_signup:
            raise serializers.ValidationError(
                "An account with this email already exists.",
                code="email_taken",
            )
        return email

    def validate_password(self, value: str) -> str:
        # Reuse Django's auth validators (min length, common password,
        # similarity, numeric-only). Raises ``ValidationError`` on failure.
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                list(exc.messages),
                code="weak_password",
            ) from exc
        return value

    def validate_date_of_birth(self, value: date | None) -> date | None:
        _validate_age_13(value)
        return value

    def validate_accept_terms(self, value: bool) -> bool:
        if not value:
            raise serializers.ValidationError(
                "You must accept the terms to continue.",
                code="terms_not_accepted",
            )
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError(
                {"confirm_password": "Passwords do not match."},
                code="password_mismatch",
            )
        return attrs


# ====================================================================
# Vendor registration
# ====================================================================
class _BusinessAddressSerializer(serializers.Serializer):
    """Bangladesh-style business address -- used as a nested field on
    ``VendorRegisterSerializer``. JSON callers send a real nested object;
    multipart callers send a JSON-encoded string in the same field. The
    JSON-string decode happens in the parent's ``to_internal_value`` so the
    nested serializer's contract stays simple."""

    street = serializers.CharField(max_length=255)
    city = serializers.CharField(max_length=80)
    district = serializers.CharField(max_length=80)
    postal_code = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")


class VendorRegisterSerializer(serializers.Serializer):
    """Vendor sign-up body -- all 4 steps collapsed for the API call.

    Multipart upload: ``trade_license_doc`` and ``nid_doc`` are required
    file fields, checked for size and real file type.
    """

    # ---- step 1: personal ----
    owner_name = serializers.CharField(max_length=150, trim_whitespace=True)
    email = serializers.EmailField()
    phone = serializers.CharField(
        max_length=20,
        validators=[BDPhoneValidator()],
    )
    password = serializers.CharField(write_only=True, trim_whitespace=False, min_length=8)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    # ---- step 2: business ----
    business_name = serializers.CharField(max_length=180, trim_whitespace=True)
    business_type = serializers.ChoiceField(
        choices=BusinessType.choices,
        default=BusinessType.SOLE_PROP,
    )
    business_phone = serializers.CharField(
        max_length=20,
        required=False,
        allow_blank=True,
        validators=[BDPhoneValidator()],
    )
    trade_license_number = serializers.CharField(max_length=80)
    business_address = _BusinessAddressSerializer()

    # ---- step 3: documents ----
    trade_license_doc = serializers.FileField(validators=_KYC_VALIDATORS)
    nid_number = serializers.CharField(max_length=40)
    nid_doc = serializers.FileField(validators=_KYC_VALIDATORS)

    # ---- storefront ----
    store_name = serializers.CharField(max_length=120, required=False, allow_blank=True)
    store_description = serializers.CharField(required=False, allow_blank=True)
    store_contact_email = serializers.EmailField(required=False, allow_blank=True)
    vendor_return_policy = serializers.CharField(required=False, allow_blank=True)
    low_stock_threshold = serializers.IntegerField(
        required=False, min_value=1, max_value=32767, default=5,
    )

    # ---- step 4: consent ----
    accept_vendor_terms = serializers.BooleanField()

    def to_internal_value(self, data):
        """Decode the JSON-string ``business_address`` field posted by
        multipart clients. JSON callers send a real nested object, so the
        override is a no-op for them. We mutate a shallow copy of ``data``
        so the original (DRF QueryDict for multipart) is preserved.
        """
        import json as _json

        if hasattr(data, "getlist"):
            # ``QueryDict`` -- read the raw string value.
            raw = data.get("business_address")
        elif isinstance(data, dict):
            raw = data.get("business_address")
        else:
            raw = None

        if isinstance(raw, str) and raw:
            try:
                parsed = _json.loads(raw)
            except _json.JSONDecodeError as exc:
                raise serializers.ValidationError(
                    {"business_address": "Must be a JSON object."},
                    code="invalid",
                ) from exc
            if not isinstance(parsed, dict):
                raise serializers.ValidationError(
                    {"business_address": "Must be a JSON object."},
                    code="invalid",
                )
            # A copy, because a ``QueryDict`` can't be changed.
            data = {key: data.get(key) for key in data} | {"business_address": parsed}
        return super().to_internal_value(data)

    def validate_email(self, value: str) -> str:
        email = value.strip().lower()
        if User.all_objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError(
                "An account with this email already exists.",
                code="email_taken",
            )
        return email

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                list(exc.messages),
                code="weak_password",
            ) from exc
        return value

    def validate_accept_vendor_terms(self, value: bool) -> bool:
        if not value:
            raise serializers.ValidationError(
                "You must accept the vendor terms to continue.",
                code="vendor_terms_not_accepted",
            )
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError(
                {"confirm_password": "Passwords do not match."},
                code="password_mismatch",
            )
        # Default store_name to business_name if blank so the slug-gen
        # in VendorProfile.save() has something to work with.
        if not attrs.get("store_name"):
            attrs["store_name"] = attrs["business_name"]
        return attrs


# ====================================================================
# Profile (GET / PATCH /api/v1/auth/profile/)
# ====================================================================
class UserInlineSerializer(serializers.ModelSerializer):
    """Tiny public-user shape -- used wherever a foreign-key to User is
    embedded in another resource (reviews, comments, etc.).  Only the
    non-sensitive fields are exposed; callers wanting the full profile
    should hit ``/api/v1/auth/profile/``."""

    avatar = serializers.SerializerMethodField()

    class Meta:
        model = CustomUser
        fields = ("id", "full_name", "email", "avatar", "date_joined")
        read_only_fields = fields

    def get_avatar(self, obj):
        avatar = getattr(obj, "avatar", None)
        if not avatar:
            return None
        request = self.context.get("request")
        try:
            url = avatar.url
        except ValueError:
            return None
        return request.build_absolute_uri(url) if request else url


class UserProfileSerializer(serializers.ModelSerializer):
    """Customer-facing profile serializer (used for PATCH and read)."""

    # The vendor's application status; the frontend routes vendors by it.
    vendor_status = serializers.SerializerMethodField()

    class Meta:
        model = CustomUser
        fields = (
            "id",
            "email",
            "full_name",
            "phone",
            "role",
            "date_of_birth",
            "gender",
            "avatar",
            "is_active",
            "is_verified",
            "date_joined",
            "vendor_status",
        )
        # ``is_verified`` is server-managed (OTP flow / admin override),
        # but the frontend needs the live value on every /auth/profile/
        # read so role gates and toasts reflect reality instead of the
        # stale claim baked into the access token at login time.
        read_only_fields = ("id", "email", "role", "is_active", "is_verified", "date_joined")

    def get_vendor_status(self, obj: CustomUser) -> str | None:
        if obj.role != UserRole.VENDOR:
            return None
        profile = getattr(obj, "vendor_profile", None)
        return profile.status if profile is not None else None

    def validate_date_of_birth(self, value):
        _validate_age_13(value)
        return value


# ====================================================================
# Vendor profile (GET / PATCH store fields)
# ====================================================================
class VendorProfileSerializer(serializers.ModelSerializer):
    """Vendor-facing profile serializer.

    ``status`` and ``rejection_reason`` are read-only -- staff change
    them via the admin queue, not via the API.

    The trade-license and NID *documents* (file URLs) are read-only
    too: the frontend surfaces them so the vendor can confirm what's
    on file, but uploads flow through ``/auth/vendor/documents/`` which
    resets ``status`` back to PENDING for re-review.
    """

    business_address = serializers.JSONField()
    trade_license_doc = serializers.SerializerMethodField()
    nid_doc = serializers.SerializerMethodField()
    store_logo = ClearableImageField(validators=[ImageValidator(max_size_mb=5)])
    store_banner = ClearableImageField(validators=[ImageValidator(max_size_mb=10)])
    units_sold = serializers.SerializerMethodField()

    class Meta:
        model = VendorProfile
        fields = (
            "id",
            "business_name",
            "owner_name",
            "business_type",
            "business_phone",
            "trade_license_number",
            "trade_license_doc",
            "nid_number",
            "nid_doc",
            "business_address",
            "status",
            "rejection_reason",
            "store_name",
            "store_slug",
            "store_description",
            "store_contact_email",
            "store_logo",
            "store_banner",
            "vendor_return_policy",
            "low_stock_threshold",
            "average_rating",
            "total_reviews",
            "units_sold",
            "approved_at",
            "created_at",
        )
        read_only_fields = (
            "id",
            "status",
            "rejection_reason",
            "store_slug",
            "trade_license_doc",
            "nid_doc",
            "average_rating",
            "total_reviews",
            "approved_at",
            "created_at",
        )

    def get_units_sold(self, obj: VendorProfile) -> int:
        products = obj.products(manager="all_objects")
        return products.aggregate(units=Sum("total_sold"))["units"] or 0

    @staticmethod
    def _absolute_file_url(serializer, obj, field_name):
        """Return an absolute URL for a ``FileField`` (or ``None``).

        Mirrors :meth:`AdminVendorApplicationSerializer.get_trade_license_doc`:
        swallows ``ValueError`` raised by ``FileField.url`` when no
        file has been uploaded yet, and falls back to a relative URL
        when no request is in the serializer context.
        """
        file_field = getattr(obj, field_name, None)
        if not file_field:
            return None
        try:
            url = file_field.url
        except ValueError:
            return None
        request = serializer.context.get("request")
        return request.build_absolute_uri(url) if request else url

    def get_trade_license_doc(self, obj: VendorProfile):
        return self._absolute_file_url(self, obj, "trade_license_doc")

    def get_nid_doc(self, obj: VendorProfile):
        return self._absolute_file_url(self, obj, "nid_doc")

    def to_representation(self, instance):
        """Rewrite `store_logo` and `store_banner` to absolute URLs.

        Default ``ModelSerializer.to_representation`` returns ``/media/...``
        (relative) for FileField / ImageField outputs. The frontend
        serves at ``:5173`` and only proxies ``/api/*`` to Django at
        ``:8000`` — so a relative URL would resolve against the React
        dev server and 404. Emitting absolute URLs makes the
        ``<img src>`` work everywhere.
        """
        data = super().to_representation(instance)
        request = self.context.get("request")
        for field_name in ("store_logo", "store_banner"):
            url = data.get(field_name)
            if not url:
                continue
            if request and url.startswith("/"):
                data[field_name] = request.build_absolute_uri(url)
        return data


# ====================================================================
# Token response
# ====================================================================
class TokenResponseSerializer(serializers.Serializer):
    """{access, refresh, user} -- what the login view returns.

    Lives here so the OpenAPI schema documents the shape; views build
    the payload via :func:`AuthService.issue_tokens` + the
    ``UserProfileSerializer``.
    """

    access = serializers.CharField(read_only=True)
    refresh = serializers.CharField(read_only=True)
    user = UserProfileSerializer(read_only=True)


# ====================================================================
# Vendor document resubmission (PATCH /api/v1/auth/vendor/documents/)
# ====================================================================
class VendorDocumentUploadSerializer(serializers.Serializer):
    """Resubmit KYC documents after INFO_REQUESTED / REJECTED."""

    trade_license_doc = serializers.FileField(required=False, validators=_KYC_VALIDATORS)
    nid_doc = serializers.FileField(required=False, validators=_KYC_VALIDATORS)

    def validate(self, attrs):
        if not attrs.get("trade_license_doc") and not attrs.get("nid_doc"):
            raise serializers.ValidationError(
                "Provide at least one document (trade license or NID).",
                code="no_documents",
            )
        return attrs


# ====================================================================
# Module 9 — Admin user management
# ====================================================================
class AdminUserSerializer(serializers.ModelSerializer):
    """Admin-facing user serializer.

    Surfaces every field the admin Users page needs (including the
    lockout counters and ``is_locked`` flag from Module 9 security).
    Sensitive fields (password hash) are intentionally not exposed.
    """

    is_locked = serializers.BooleanField(read_only=True)
    failed_login_attempts = serializers.IntegerField(read_only=True)
    last_failed_login = serializers.DateTimeField(read_only=True)
    vendor_status = serializers.SerializerMethodField()

    class Meta:
        model = CustomUser
        fields = (
            "id",
            "email",
            "full_name",
            "phone",
            "role",
            "is_active",
            "is_staff",
            "is_locked",
            "failed_login_attempts",
            "last_failed_login",
            "date_joined",
            "last_login",
            "vendor_status",
        )
        read_only_fields = fields

    def get_vendor_status(self, obj: CustomUser):
        profile = getattr(obj, "vendor_profile", None)
        return profile.status if profile is not None else None


class AdminUserRoleChangeSerializer(serializers.Serializer):
    """Body for ``PATCH /admin/users/{id}/change-role/``."""

    role = serializers.ChoiceField(choices=[r.value for r in UserRole])


# ====================================================================
# Module 9 — admin vendor approval queue
# ====================================================================
class AdminVendorApplicationSerializer(serializers.ModelSerializer):
    """Vendor application row for ``GET /admin/vendors/`` + pending list.

    Read-only. Combines VendorProfile fields with the vendor user's
    account info (joined via select_related in the view).
    """

    vendor_id = serializers.CharField(source="pk", read_only=True)
    user_id = serializers.UUIDField(read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    phone = serializers.CharField(source="user.phone", read_only=True)
    is_user_active = serializers.BooleanField(source="user.is_active", read_only=True)
    status = serializers.CharField(read_only=True)
    business_type = serializers.CharField(read_only=True)
    rejection_reason = serializers.CharField(read_only=True, allow_blank=True)
    approved_at = serializers.DateTimeField(read_only=True)
    approved_by = serializers.SerializerMethodField()
    trade_license_doc = serializers.SerializerMethodField()
    nid_doc = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)

    class Meta:
        model = VendorProfile
        fields = (
            "vendor_id",
            "user_id",
            "email",
            "full_name",
            "phone",
            "is_user_active",
            "status",
            "business_name",
            "business_type",
            "trade_license_number",
            "trade_license_doc",
            "nid_doc",
            "business_address",
            "store_name",
            "store_slug",
            "store_description",
            "store_contact_email",
            "rejection_reason",
            "approved_at",
            "approved_by",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_approved_by(self, obj: VendorProfile):
        return str(obj.approved_by_id) if obj.approved_by_id else None

    @staticmethod
    def _absolute_file_url(serializer, obj, field_name):
        """Return an absolute URL for a ``FileField`` (or ``None``).

        Mirrors :meth:`UserInlineSerializer.get_avatar`: swallows
        ``ValueError`` raised by ``FileField.url`` when no file has
        been uploaded yet, and falls back to a relative URL when no
        request is in the serializer context.
        """
        file_field = getattr(obj, field_name, None)
        if not file_field:
            return None
        try:
            url = file_field.url
        except ValueError:
            return None
        request = serializer.context.get("request")
        return request.build_absolute_uri(url) if request else url

    def get_trade_license_doc(self, obj: VendorProfile):
        return self._absolute_file_url(self, obj, "trade_license_doc")

    def get_nid_doc(self, obj: VendorProfile):
        return self._absolute_file_url(self, obj, "nid_doc")


class AdminVendorRejectSerializer(serializers.Serializer):
    """Body for ``POST /admin/vendors/{id}/reject/`` — reason is required."""

    reason = serializers.CharField(min_length=3, max_length=2000, trim_whitespace=True)

# ─────────────────────── OTP / email-verification ───────────────────────
class VerifyOTPSerializer(serializers.Serializer):
    """Body for ``POST /api/v1/auth/verify-email/``.

    Two fields only: the email (used to look up the user) + the 6-digit
    numeric code. ``email`` is case-normalised in ``validate_email``.
    """

    email = serializers.EmailField()
    code = serializers.CharField(min_length=6, max_length=6)

    def validate_email(self, value: str) -> str:
        return value.strip().lower()

    def validate_code(self, value: str) -> str:
        v = value.strip()
        if not v.isdigit():
            raise serializers.ValidationError(_("Code must be digits only."))
        return v


class RequestOTPResendSerializer(serializers.Serializer):
    """Body for ``POST /api/v1/auth/resend-otp/`` -- email only.

    Used both by the signup flow (re-request the first code) and by
    future password-reset flows (request the reset code).
    """

    email = serializers.EmailField()

    def validate_email(self, value: str) -> str:
        return value.strip().lower()


class ChangePasswordSerializer(serializers.Serializer):
    """Body for ``POST /api/v1/auth/change-password/`` (authenticated).

    Mirrors Django's built-in ``PasswordChangeForm`` shape but accepts a
    flat JSON body so the frontend can submit it via axios. We re-validate
    the new password against Django's auth validators (min length, common
    password, similarity, numeric-only) so a weak password is rejected at
    the API boundary instead of relying on the client.
    """

    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False, min_length=8)
    confirm_new_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_current_password(self, value: str) -> str:
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError(
                _("Current password is incorrect."),
                code="invalid_current_password",
            )
        return value

    def validate_new_password(self, value: str) -> str:
        # Reuse the same validators as registration so the policy is
        # uniform: min length 8, not in the common-password list, not
        # entirely numeric, not too similar to the user's personal info.
        user = self.context["request"].user
        try:
            validate_password(value, user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                list(exc.messages),
                code="weak_password",
            ) from exc
        return value

    def validate(self, attrs):
        if attrs["new_password"] != attrs["confirm_new_password"]:
            raise serializers.ValidationError(
                {"confirm_new_password": "Passwords do not match."},
                code="password_mismatch",
            )
        if attrs["current_password"] == attrs["new_password"]:
            raise serializers.ValidationError(
                {"new_password": "New password must be different from the current one."},
                code="same_password",
            )
        return attrs


class PasswordResetConfirmSerializer(serializers.Serializer):
    """Body for ``POST /api/v1/auth/password/reset/confirm/``.

    The service checks the password policy, because that needs the user.
    """

    email = serializers.EmailField()
    code = serializers.RegexField(r"^\d{6}$", error_messages={"invalid": "Enter the 6-digit code."})
    new_password = serializers.CharField(write_only=True, trim_whitespace=False, min_length=8)
    confirm_new_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["new_password"] != attrs["confirm_new_password"]:
            raise serializers.ValidationError(
                {"confirm_new_password": "Passwords do not match."},
                code="password_mismatch",
            )
        return attrs


# ====================================================================
# Public storefront (GET /api/v1/vendors/<store_slug>/)
# ====================================================================
class PublicStoreSerializer(serializers.ModelSerializer):
    """What any visitor may see of a store -- no KYC or contact person."""

    product_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = VendorProfile
        fields = (
            "id",
            "store_name",
            "store_slug",
            "store_description",
            "store_contact_email",
            "store_logo",
            "store_banner",
            "vendor_return_policy",
            "average_rating",
            "total_reviews",
            "product_count",
            "approved_at",
        )
        read_only_fields = fields
