"""Serializers for the compatibility / PC Builder domain (Module 8).

Public shapes follow the contract from ``PCCraft_Master_Spec_v4.md``
sections ``2.10`` and ``MODULE 8``:

* ``CompatibilityAttributeSerializer`` -- the small admin-managed table
  that lists every spec attribute the rule engine understands.
* ``CompatibilityRuleSerializer`` -- admin-managed CRUD shape. Categories
  are referenced by slug so admin tooling can use the same identifier
  the catalog does; the response embeds a nested ``name`` so the UI
  doesn't need to resolve the slug client-side.
* ``PCBuildSerializer`` -- nested ``slots`` dict covering all 11 slots
  (empty slots render as ``null`` so the UI never needs to special-case
  a missing key) plus a freshly-computed ``compatibility_results`` list
  and the wattage summary.
"""
from __future__ import annotations

from decimal import Decimal

from django.db.models import Prefetch
from rest_framework import serializers

from apps.categories.models import Category
from apps.categories.serializers import CategoryInlineSerializer
from apps.compatibility.models import (
    CompatibilityAttribute,
    CompatibilityRule,
    PCBuild,
    PCBuildItem,
    PCBuildSlot,
)
from apps.compatibility.services import SLOT_CATEGORY_SLUGS, CompatibilityService
from apps.products.models import Product
from apps.products.serializers import ProductListSerializer


# ====================================================================
# Slots
# ====================================================================
def resolve_slots(slot_ids: dict, *, strict: bool = True, kept_ids=frozenset()) -> dict:
    """Turn ``{slot: product id | None}`` into ``{slot: Product | None}``.

    Unknown slots, and products from another category, are always refused.
    ``strict`` also refuses products shoppers can't buy, except ``kept_ids``;
    otherwise those become empty slots.
    """
    unknown = sorted(set(slot_ids) - set(PCBuildSlot.values))
    if unknown:
        raise serializers.ValidationError(
            "Unknown slot: %s. Valid slots: %s"
            % (", ".join(unknown), ", ".join(PCBuildSlot.values))
        )
    ids = {pid for pid in slot_ids.values() if pid}
    products = {
        str(p.pk): p for p in Product.objects.public().for_cards().filter(pk__in=ids)
    }
    if kept_ids:
        kept = Product.objects.for_cards().filter(pk__in=ids & set(kept_ids))
        products.update({str(p.pk): p for p in kept})

    resolved = {}
    for slot, pid in slot_ids.items():
        product = resolved[slot] = products.get(str(pid)) if pid else None
        label = PCBuildSlot(slot).label
        if product is None:
            if pid and strict:
                raise serializers.ValidationError(
                    "%s: this product is no longer available." % label
                )
            continue
        parent = product.category.parent
        if SLOT_CATEGORY_SLUGS[slot] not in (
            product.category.slug, parent.slug if parent else None,
        ):
            raise serializers.ValidationError(
                "%s: %s belongs to another category." % (label, product.name)
            )
    return resolved


def evaluate_build(slot_map: dict, context: dict, rules=None) -> dict:
    """Parts, results, wattage and price of a build, ready to send."""
    parts = [part for part in slot_map.values() if part is not None]
    return {
        "slots": {
            slot: ProductListSerializer(part, context=context).data if part else None
            for slot, part in slot_map.items()
        },
        "results": [
            result.as_dict() for result in CompatibilityService.check_build(slot_map, rules)
        ],
        "wattage": CompatibilityService.compute_wattage_summary(slot_map),
        "total_price": str(
            sum((part.effective_price for part in parts), start=Decimal("0.00"))
        ),
    }


# ====================================================================
# Attributes
# ====================================================================
class CompatibilityAttributeSerializer(serializers.ModelSerializer):
    """Read/write shape for ``CompatibilityAttribute``.

    All fields are exposed because the admin form needs them and the
    table is small enough to render without projection.
    """

    class Meta:
        model = CompatibilityAttribute
        fields = (
            "id",
            "name",
            "description",
            "data_type",
            "created_at",
            "updated_at",
            "is_active",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_name(self, value: str) -> str:
        cleaned = (value or "").strip().lower().replace(" ", "_")
        if not cleaned:
            raise serializers.ValidationError("Name is required.")
        return cleaned

# ====================================================================
# Rules
# ====================================================================
class CompatibilityRuleSerializer(serializers.ModelSerializer):
    """Read/write shape for ``CompatibilityRule``.

    Write input uses slug + name identifiers so admin tooling can talk
    the same vocabulary as the catalog. The response embeds a richer
    category representation (id+slug+name) so the UI table doesn't need
    to refetch.
    """

    category_a = serializers.SlugRelatedField(
        slug_field="slug", queryset=Category.objects.all(),
    )
    category_b = serializers.SlugRelatedField(
        slug_field="slug", queryset=Category.objects.all(),
    )
    attribute_a = serializers.SlugRelatedField(
        slug_field="name", queryset=CompatibilityAttribute.all_objects.all(),
    )
    attribute_b = serializers.SlugRelatedField(
        slug_field="name", queryset=CompatibilityAttribute.all_objects.all(),
    )

    # ---- read-only nested views ----
    category_a_detail = CategoryInlineSerializer(source="category_a", read_only=True)
    category_b_detail = CategoryInlineSerializer(source="category_b", read_only=True)
    attribute_a_detail = CompatibilityAttributeSerializer(source="attribute_a", read_only=True)
    attribute_b_detail = CompatibilityAttributeSerializer(source="attribute_b", read_only=True)

    class Meta:
        model = CompatibilityRule
        fields = (
            "id",
            "rule_name",
            "category_a",
            "category_b",
            "attribute_a",
            "attribute_b",
            "category_a_detail",
            "category_b_detail",
            "attribute_a_detail",
            "attribute_b_detail",
            "rule_type",
            "severity",
            "description",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "category_a_detail",
            "category_b_detail",
            "attribute_a_detail",
            "attribute_b_detail",
            "created_at",
            "updated_at",
        )

    def validate(self, attrs):
        # Block identical a/b sides -- meaningless rule and would loop
        # the engine. Soft constraint (not a DB constraint) so future
        # tooling can override for special cases.
        cat_a = attrs.get("category_a") or getattr(self.instance, "category_a", None)
        cat_b = attrs.get("category_b") or getattr(self.instance, "category_b", None)
        attr_a = attrs.get("attribute_a") or getattr(self.instance, "attribute_a", None)
        attr_b = attrs.get("attribute_b") or getattr(self.instance, "attribute_b", None)
        if (
            cat_a is not None
            and cat_b is not None
            and attr_a is not None
            and attr_b is not None
            and cat_a == cat_b
            and attr_a == attr_b
        ):
            raise serializers.ValidationError(
                "Category A and Category B must differ (or use different attributes).",
            )
        return attrs


# ====================================================================
# PC Build
# ====================================================================
class PCBuildItemWriteSerializer(serializers.Serializer):
    """One slot of a build: ``"<uuid>"`` or ``{"product_id": "<uuid>"}``.

    ``null`` or an empty string empties the slot.
    """

    product_id = serializers.UUIDField(required=False, allow_null=True)

    def __init__(self, *args, **kwargs):
        kwargs.setdefault("allow_null", True)
        super().__init__(*args, **kwargs)

    def to_internal_value(self, data):
        if isinstance(data, dict):
            data = data.get("product_id")
        return super().to_internal_value({"product_id": data or None})


class PCBuildWriteSerializer(serializers.ModelSerializer):
    """Write shape -- used for both POST and PATCH.

    The ``slots`` field is a flexible mapping (slot_key -> product_id);
    the service layer normalises it into PCBuildItem rows.
    """

    slots = serializers.DictField(
        child=PCBuildItemWriteSerializer(),
        required=False,
        allow_empty=True,
    )

    class Meta:
        model = PCBuild
        fields = ("name", "is_public", "slots")

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Name is required.")
        return cleaned

    def validate_slots(self, value: dict) -> dict:
        """``{slot: Product | None}`` for the slots that were sent."""
        ids = {
            slot: (choice or {}).get("product_id") for slot, choice in value.items()
        }
        # A part that has gone off sale since may stay in the build it is in.
        kept = set()
        if self.instance is not None:
            kept = {item.product_id for item in self.instance.items.all() if item.product_id}
        return resolve_slots(ids, kept_ids=kept)


class PCBuildReadSerializer(serializers.ModelSerializer):
    """A build with its parts, compatibility results and wattage.

    ``slots`` always carries every ``PCBuildSlot`` key, ``null`` when empty.
    ``total_price`` is what the parts cost now. Load ``items`` with
    :meth:`prefetch` so a list of builds costs a fixed number of queries.
    """

    class Meta:
        model = PCBuild
        fields = (
            "id",
            "name",
            "status",
            "total_price",
            "share_token",
            "is_public",
            "user_id",
            "slots",
            "compatibility_results",
            "wattage",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    slots = serializers.DictField(read_only=True)
    compatibility_results = serializers.ListField(read_only=True)
    wattage = serializers.DictField(read_only=True)

    @staticmethod
    def prefetch() -> Prefetch:
        return Prefetch(
            "items",
            queryset=PCBuildItem.objects.prefetch_related(
                Prefetch("product", queryset=Product.objects.for_cards())
            ),
        )

    def to_representation(self, build: PCBuild) -> dict:
        slot_map = dict.fromkeys(PCBuildSlot.values)
        slot_map.update({item.slot: item.product for item in build.items.all()})
        if "compatibility_rules" not in self.context:
            self.context["compatibility_rules"] = CompatibilityService.active_rules()
        payload = evaluate_build(
            slot_map, self.context, rules=self.context["compatibility_rules"],
        )
        return {
            "id": build.pk,
            "name": build.name,
            "status": build.status,
            "total_price": payload["total_price"],
            "share_token": str(build.share_token),
            "is_public": build.is_public,
            "user_id": str(build.user_id) if build.user_id else None,
            "slots": payload["slots"],
            "compatibility_results": payload["results"],
            "wattage": payload["wattage"],
            "created_at": self.fields["created_at"].to_representation(build.created_at),
            "updated_at": self.fields["updated_at"].to_representation(build.updated_at),
        }


# ====================================================================
# Public check payload (no DB persistence)
# ====================================================================
class CompatibilityCheckRequestSerializer(serializers.Serializer):
    """Body of ``POST /api/v1/compatibility/check/``.

    Accepts a flat ``slots`` map of slot_key -> product_id. Unknown slot
    keys are rejected, and so is a product in a slot of another category.
    Products that are no longer on sale count as empty slots.
    """

    slots = serializers.DictField(
        child=serializers.UUIDField(allow_null=True),
        required=True,
        allow_empty=True,
    )

    def validate_slots(self, value: dict) -> dict:
        return resolve_slots(value, strict=False)


class FitRequestSerializer(serializers.Serializer):
    """Body of ``POST /api/v1/compatibility/fit/``: a build and some products."""

    slots = serializers.DictField(child=serializers.UUIDField(allow_null=True))
    products = serializers.ListField(child=serializers.UUIDField(), max_length=60)

    def validate_slots(self, value: dict) -> dict:
        return resolve_slots(value, strict=False)


class FitResultSerializer(serializers.Serializer):
    """How one product gets on with a build."""

    status = serializers.ChoiceField(choices=("OK", "WARNING", "ERROR"))
    message = serializers.CharField()


class _CompatibilityResultRowSerializer(serializers.Serializer):
    """Spec §2.10 ``CompatibilityResult`` wire shape.

    Exactly five fields, in this order -- the frontend binds to them
    directly without projection:

    * ``rule_name``
    * ``status`` -- ``OK`` / ``WARNING`` / ``ERROR`` / ``INFO``
    * ``message`` -- human-readable
    * ``category_a`` / ``category_b`` -- rule's category pair
    """

    rule_name = serializers.CharField()
    status = serializers.CharField()
    message = serializers.CharField()
    category_a = serializers.CharField()
    category_b = serializers.CharField()


class CompatibilityCheckResponseSerializer(serializers.Serializer):
    """Response of ``POST /api/v1/compatibility/check/``.

    Envelope::

        {
          "slots":       {CPU: product card | null, ...},
          "results":     [CompatibilityResult, ...],   # spec §2.10 wire shape
          "wattage":     {estimated_tdp, psu_wattage,
                           psu_headroom, status, message},
          "total_price": "1234.56",
        }
    """

    slots = serializers.DictField()
    results = _CompatibilityResultRowSerializer(many=True)
    wattage = serializers.DictField()
    total_price = serializers.CharField()
