"""django-filter integration for products.

Prices are filtered and sorted on ``effective_price_db`` (see
``ProductQuerySet.with_effective_price``), so shoppers get results for the
price they would actually pay.
"""
from __future__ import annotations

from uuid import UUID

from django.db.models import F
from django_filters import (
    BaseInFilter,
    BooleanFilter,
    CharFilter,
    FilterSet,
    NumberFilter,
    OrderingFilter,
)
from rest_framework.exceptions import ValidationError

from apps.categories.models import Category
from apps.compatibility.services import CompatibilityService
from apps.products.facets import spec_filters
from apps.products.models import Product
from apps.products.services import ProductSearchService


class CharInFilter(BaseInFilter, CharFilter):
    """Comma-separated list of strings (e.g. brand slugs)."""



class ProductOrderingFilter(OrderingFilter):
    """Adds ``relevance``, which only means something next to ``search``."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.extra["choices"] = [("relevance", "Best match"), *self.extra["choices"]]

    def filter(self, qs, value):
        if value and "relevance" in value:
            # ``filter_search`` has put the best matches first already.
            return qs
        return super().filter(qs, value)


class ProductFilter(FilterSet):
    """Filters of the public catalogue and of ``/api/v1/search/``.

    * ``category`` — root or leaf slug; includes descendants.
    * ``brand``    — comma-separated list of brand slugs.
    * ``min_price``/``max_price`` — applied to the discounted price when
      the window is active, else the base price.
    * ``min_rating`` — average review score, 1 to 5.
    * ``in_stock`` — boolean; matches ``stock_quantity > 0``.
    * ``featured`` — boolean; ``is_featured=True``.
    * ``vendor``   — vendor id.
    * ``search``   — words to look for; best matches first, unless
      ``ordering`` says otherwise.
    * ``is_featured`` is admin-set; ``featured=1`` is exposed publicly.
    * ``fits``     — comma-separated product ids of a PC build; hides parts
      that clash with them. Needs a ``category``.
    * ``spec__<key>`` — see :mod:`apps.products.facets`.
    """

    category = CharInFilter(method="filter_category")
    brand = CharInFilter(method="filter_brand")
    min_price = NumberFilter(method="filter_min_price")
    max_price = NumberFilter(method="filter_max_price")
    min_rating = NumberFilter(field_name="average_rating", lookup_expr="gte")
    in_stock = BooleanFilter(method="filter_in_stock")
    featured = BooleanFilter(method="filter_featured")
    on_sale = BooleanFilter(method="filter_on_sale")
    vendor = NumberFilter(field_name="vendor_id")
    fits = CharInFilter(method="filter_fits")
    search = CharFilter(method="filter_search")

    ordering = ProductOrderingFilter(
        fields=(
            ("effective_price_db", "price"),
            ("created_at", "created_at"),
            ("average_rating", "avg_rating"),
            ("total_sold", "popularity"),
            ("discount_percent_db", "discount_percent"),
            ("name", "name"),
        ),
    )

    class Meta:
        model = Product
        fields = ("category", "brand", "min_price", "max_price", "min_rating",
                  "in_stock", "featured", "on_sale", "vendor", "fits", "search", "ordering")

    # ------------------------------------------------------------------
    # Filter implementations
    # ------------------------------------------------------------------
    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset.with_effective_price())
        for spec_filter in spec_filters(self.data):
            if spec_filter.is_active:
                queryset = spec_filter.apply(queryset)
        # Last, because it checks the products that are left one by one.
        parts = self.form.cleaned_data.get("fits")
        if parts and self.form.cleaned_data.get("category"):
            queryset = CompatibilityService.exclude_misfits(queryset, parts)
        return queryset

    def filter_category(self, queryset, name, value):
        return queryset.filter(category_id__in=Category.ids_with_children(value))

    def filter_brand(self, queryset, name, value):
        return queryset.filter(brand__slug__in=list(value))

    def filter_min_price(self, queryset, name, value):
        return queryset.filter(effective_price_db__gte=value)

    def filter_max_price(self, queryset, name, value):
        return queryset.filter(effective_price_db__lte=value)

    def filter_in_stock(self, queryset, name, value):
        if value:
            return queryset.filter(stock_quantity__gt=0)
        return queryset.filter(stock_quantity=0)

    def filter_featured(self, queryset, name, value):
        if value:
            return queryset.filter(is_featured=True)
        return queryset.filter(is_featured=False)

    def filter_on_sale(self, queryset, name, value):
        """True iff the product sells below its list price right now."""
        if not value:
            return queryset
        return queryset.filter(effective_price_db__lt=F("base_price"))

    def filter_fits(self, queryset, name, value):
        for part in value:
            try:
                UUID(part)
            except ValueError:
                raise ValidationError({name: ["Use product ids, separated by commas."]}) from None
        return queryset  # filter_queryset() applies it

    def filter_search(self, queryset, name, value):
        # PostgreSQL can't store NUL characters, so nothing contains one.
        term = value.replace("\x00", "").strip()
        if not term:
            return queryset
        return ProductSearchService.match(queryset, term).order_by(
            "-_rank", "-total_sold", "pk",
        )
