"""Django admin for the recommendations app (Module 7)."""
from __future__ import annotations

from django.contrib import admin
from django.urls import reverse
from django.utils.html import format_html

from apps.products.models import Product
from apps.recommendations.models import (
    FrequentlyBoughtTogetherRule,
    ProductView,
    SearchLog,
)


class FrequentlyBoughtTogetherRuleInline(admin.TabularInline):
    """Editable FBT rules under the Product admin.

    Lets an admin curate pairings without leaving the product page:
    add a row, pick the companion product, set a weight, save. The
    order is ``-weight, related`` so the strongest signal rises to
    the top inside the inline.
    """

    model = FrequentlyBoughtTogetherRule
    fk_name = "primary"
    extra = 1
    fields = ("related", "weight", "label", "is_active")
    autocomplete_fields = ("related",)
    verbose_name = "FBT pairing"
    verbose_name_plural = "FBT pairings (manual Frequently-Bought-Together)"


@admin.register(FrequentlyBoughtTogetherRule)
class FrequentlyBoughtTogetherRuleAdmin(admin.ModelAdmin):
    list_display = ("primary_link", "related_link", "weight", "label", "is_active", "updated_at")
    list_filter = ("is_active",)
    search_fields = ("primary__name", "primary__slug", "related__name", "related__slug", "label")
    autocomplete_fields = ("primary", "related")
    list_editable = ("weight", "is_active")
    readonly_fields = ("id", "created_at", "updated_at")

    @admin.display(description="Primary product")
    def primary_link(self, obj):
        url = reverse("admin:products_product_change", args=[obj.primary_id])
        return format_html('<a href="{}">{}</a>', url, obj.primary.name)

    @admin.display(description="Recommended companion")
    def related_link(self, obj):
        url = reverse("admin:products_product_change", args=[obj.related_id])
        return format_html('<a href="{}">{}</a>', url, obj.related.name)


@admin.register(ProductView)
class ProductViewAdmin(admin.ModelAdmin):
    list_display = ("product", "user", "session_key_short", "viewed_at")
    list_filter = ("viewed_at",)
    search_fields = ("product__name", "product__slug", "user__email", "session_key")
    readonly_fields = ("product", "user", "session_key", "viewed_at", "created_at", "updated_at")
    date_hierarchy = "viewed_at"

    @admin.display(description="Session")
    def session_key_short(self, obj):
        return obj.session_key[:12] + "…" if obj.session_key else "—"


@admin.register(SearchLog)
class SearchLogAdmin(admin.ModelAdmin):
    list_display = ("query", "user", "results_count", "timestamp")
    list_filter = ("timestamp",)
    search_fields = ("query", "user__email")
    readonly_fields = ("query", "user", "results_count", "timestamp")
    date_hierarchy = "timestamp"


# Attach the FBT inline to the existing ProductAdmin without duplicating
# its registration (Django would otherwise raise ``AlreadyRegistered``).
def _attach_fbt_inline():
    from apps.products.admin import ProductAdmin
    # Avoid double-attaching if this module is reloaded (e.g. tests).
    for inline in ProductAdmin.inlines:
        if inline is FrequentlyBoughtTogetherRuleInline:
            return
    ProductAdmin.inlines = list(ProductAdmin.inlines) + [FrequentlyBoughtTogetherRuleInline]


_attach_fbt_inline()
