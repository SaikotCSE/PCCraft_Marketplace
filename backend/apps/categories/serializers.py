"""Serializers for the categories app."""
from __future__ import annotations

from rest_framework import serializers

from apps.categories.models import Category

SPEC_TYPES = ("str", "int", "float", "bool", "list[str]", "dict")
_TYPE_ALIASES = {
    "string": "str", "text": "str", "integer": "int", "number": "float", "boolean": "bool",
}


class SpecTemplateField(serializers.JSONField):
    """The spec fields of a category: ``[{"key", "label", "type"}, ...]``.

    ``"filter": true`` offers the field as a filter in the shop.
    """

    def to_internal_value(self, data):
        template = super().to_internal_value(data) or []
        if not isinstance(template, list):
            raise serializers.ValidationError("Must be a list of spec fields.")
        rows, seen = [], set()
        for number, entry in enumerate(template, start=1):
            entry = entry if isinstance(entry, dict) else {}
            key = str(entry.get("key") or "").strip()
            if not key:
                raise serializers.ValidationError(f"Spec field {number} has no key.")
            if key in seen:
                raise serializers.ValidationError(f'The key "{key}" is used twice.')
            kind = entry.get("type") or "str"
            kind = _TYPE_ALIASES.get(kind, kind)
            if kind not in SPEC_TYPES:
                raise serializers.ValidationError(
                    f'"{key}" has an unknown type. Use one of: {", ".join(SPEC_TYPES)}.'
                )
            seen.add(key)
            label = str(entry.get("label") or "").strip() or key.replace("_", " ").capitalize()
            row = {**entry, "key": key, "label": label, "type": kind}
            if row.pop("filter", False) and kind != "dict":
                row["filter"] = True
            rows.append(row)
        return rows


# ====================================================================
# Read serializers
# ====================================================================
class CategoryInlineSerializer(serializers.ModelSerializer):
    """What a product card shows of its category."""

    parent = serializers.SlugRelatedField(read_only=True, slug_field="slug")

    class Meta:
        model = Category
        fields = ("id", "name", "slug", "parent")


class CategoryWithSpecsSerializer(CategoryInlineSerializer):
    """For the product page, which labels its specs from the template."""

    class Meta(CategoryInlineSerializer.Meta):
        fields = CategoryInlineSerializer.Meta.fields + ("spec_template",)


class CategoryListSerializer(serializers.ModelSerializer):
    """Compact representation used in dropdowns / breadcrumbs."""

    parent = serializers.SlugRelatedField(read_only=True, slug_field="slug")
    product_count = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = (
            "id",
            "name",
            "slug",
            "parent",
            "icon",
            "image",
            "display_order",
            "is_active",
            "product_count",
            # Exposed so the vendor product form can render category-specific
            # spec inputs (specs: keyboard tpl, powersupply tpl, …).
            "spec_template",
        )

    def get_product_count(self, obj: Category) -> int:
        count = getattr(obj, "product_count", None)
        return obj.products.public().count() if count is None else count


class CategoryDetailSerializer(serializers.ModelSerializer):
    """Single-category response with spec template + parent meta."""

    parent = CategoryListSerializer(read_only=True)

    class Meta:
        model = Category
        fields = (
            "id",
            "name",
            "slug",
            "parent",
            "description",
            "icon",
            "image",
            "display_order",
            "is_active",
            "spec_template",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")
