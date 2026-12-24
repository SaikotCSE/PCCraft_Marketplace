"""Read-only Django admin pages for the audit trail."""
from __future__ import annotations

from django.contrib import admin

from apps.common.models import AuditLog, LoginAttempt


class _ReadOnlyAdmin(admin.ModelAdmin):
    """An audit trail that can be edited is not an audit trail."""

    def has_add_permission(self, request) -> bool:
        return False

    def has_change_permission(self, request, obj=None) -> bool:
        return False

    def has_delete_permission(self, request, obj=None) -> bool:
        return False


@admin.register(AuditLog)
class AuditLogAdmin(_ReadOnlyAdmin):
    list_display = ("timestamp", "action", "actor", "target_type", "target_id", "ip_address")
    list_filter = ("action", "target_type")
    search_fields = ("action", "target_id", "actor__email")
    date_hierarchy = "timestamp"
    list_select_related = ("actor",)


@admin.register(LoginAttempt)
class LoginAttemptAdmin(_ReadOnlyAdmin):
    list_display = ("timestamp", "email", "success", "failure_reason", "ip_address")
    list_filter = ("success", "failure_reason")
    search_fields = ("email", "ip_address")
    date_hierarchy = "timestamp"
