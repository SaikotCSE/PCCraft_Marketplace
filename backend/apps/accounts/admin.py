from django import forms
from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from django.contrib.auth.forms import BaseUserCreationForm, UserChangeForm

from apps.accounts.models import CustomerProfile, CustomUser, VendorProfile


class CustomUserCreationForm(BaseUserCreationForm):
    class Meta:
        model = CustomUser
        fields = ("email", "full_name", "role")
        field_classes = {"email": forms.EmailField}

    def clean_email(self):
        # Login lowercases what the user types, so store it that way.
        return self.cleaned_data["email"].lower()


class CustomUserChangeForm(UserChangeForm):
    class Meta:
        model = CustomUser
        fields = "__all__"
        field_classes = {"email": forms.EmailField}

    def clean_email(self):
        return self.cleaned_data["email"].lower()


@admin.register(CustomUser)
class CustomUserAdmin(UserAdmin):
    """``UserAdmin`` hashes passwords; a plain ``ModelAdmin`` stores them raw."""

    form = CustomUserChangeForm
    add_form = CustomUserCreationForm
    list_display = ("email", "full_name", "role", "is_verified", "is_active", "date_joined")
    list_filter = ("role", "is_verified", "is_active", "is_staff")
    search_fields = ("email", "full_name", "phone")
    ordering = ("-date_joined",)
    readonly_fields = ("date_joined", "last_login", "last_failed_login")
    fieldsets = (
        (None, {"fields": ("email", "password")}),
        ("Profile", {"fields": ("full_name", "phone", "date_of_birth", "gender", "avatar")}),
        ("Access", {
            "fields": (
                "role", "is_active", "is_verified", "is_staff", "is_superuser",
                "groups", "user_permissions",
            ),
        }),
        ("Lockout", {"fields": ("is_locked", "failed_login_attempts", "last_failed_login")}),
        ("Dates", {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (None, {
            "classes": ("wide",),
            "fields": ("email", "full_name", "role", "password1", "password2"),
        }),
    )


@admin.register(CustomerProfile)
class CustomerProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "loyalty_points", "created_at")
    search_fields = ("user__email",)
    raw_id_fields = ("user", "default_shipping_address")


@admin.register(VendorProfile)
class VendorProfileAdmin(admin.ModelAdmin):
    list_display = ("store_name", "store_slug", "user", "status", "approved_at")
    list_filter = ("status", "business_type")
    search_fields = ("store_name", "store_slug", "user__email", "trade_license_number")
    raw_id_fields = ("user", "approved_by")
    list_select_related = ("user",)
