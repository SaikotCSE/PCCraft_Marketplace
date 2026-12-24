"""Serializers for the brands app."""
from __future__ import annotations

from rest_framework import serializers

from apps.brands.models import Brand


class BrandInlineSerializer(serializers.ModelSerializer):
    """What a product card shows of its brand."""

    class Meta:
        model = Brand
        fields = ("id", "name", "slug", "logo")


class BrandListSerializer(serializers.ModelSerializer):
    """Compact representation used in dropdowns and pickers."""

    product_count = serializers.SerializerMethodField()

    class Meta:
        model = Brand
        fields = (
            "id",
            "name",
            "slug",
            "logo",
            "is_featured",
            "is_active",
            "product_count",
        )

    def get_product_count(self, obj: Brand) -> int:
        # Lists set it on every row up front.
        count = getattr(obj, "product_count", None)
        return obj.products.public().count() if count is None else count


class BrandDetailSerializer(serializers.ModelSerializer):
    """Single-brand response."""

    total_products = serializers.SerializerMethodField()

    class Meta:
        model = Brand
        fields = (
            "id",
            "name",
            "slug",
            "logo",
            "banner",
            "description",
            "website",
            "is_featured",
            "is_active",
            "display_order",
            "average_rating",
            "total_products",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "average_rating", "total_products",
                            "created_at", "updated_at")

    def get_total_products(self, obj: Brand) -> int:
        return obj.products.public().count()
