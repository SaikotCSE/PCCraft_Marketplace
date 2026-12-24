"""Admin brand serializers (Module 9).

Same shape as the public ``BrandListSerializer`` / ``BrandDetailSerializer``
but with extra admin-facing fields (``product_count``), and the serializer
for everything that writes a brand.
"""
from __future__ import annotations

from rest_framework import serializers

from apps.brands.models import Brand
from apps.common.fields import ClearableImageField
from apps.common.validators import ImageValidator
from apps.products.models import Product


class BrandAdminListSerializer(serializers.ModelSerializer):
    """Row shape for the admin brands table."""

    product_count = serializers.SerializerMethodField()

    class Meta:
        model = Brand
        fields = (
            "id",
            "name",
            "slug",
            "logo",
            "banner",
            "website",
            "is_featured",
            "is_active",
            "display_order",
            "product_count",
            "created_at",
            "updated_at",
        )

    def get_product_count(self, obj: Brand) -> int:
        # Every row counts here, drafts too: they all block a delete.
        count = getattr(obj, "product_count", None)
        return Product.all_objects.filter(brand=obj).count() if count is None else count


class BrandAdminDetailSerializer(BrandAdminListSerializer):
    """Detail shape for the admin brand page (full row + metrics)."""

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
            "product_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id", "average_rating", "product_count",
            "created_at", "updated_at",
        )

class BrandAdminWriteSerializer(serializers.ModelSerializer):
    logo = ClearableImageField(validators=[ImageValidator(max_size_mb=2)])
    banner = ClearableImageField(validators=[ImageValidator(max_size_mb=8)])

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
        )
        read_only_fields = ("id",)
        extra_kwargs = {
            "slug": {"required": False, "allow_blank": True},
            # Without this a multipart request that omits it means "False".
            "is_active": {"default": True},
        }
        # The unique-slug validator would make the slug required. The model
        # generates a missing one, and the service refuses a duplicate.
        validators = []
