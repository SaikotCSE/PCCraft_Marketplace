"""Wishlist serializers. The shape matches the cart: ``{items, item_count}``."""
from __future__ import annotations

from rest_framework import serializers

from apps.products.serializers import ProductListSerializer
from apps.wishlist.models import Wishlist, WishlistItem
from apps.wishlist.services import WishlistService


class WishlistItemSerializer(serializers.ModelSerializer):
    """A saved product. ``is_unavailable`` means it can't be bought now."""

    product = ProductListSerializer(read_only=True)
    is_unavailable = serializers.SerializerMethodField()

    class Meta:
        model = WishlistItem
        fields = ("id", "product", "is_unavailable", "created_at", "updated_at")
        read_only_fields = fields

    def get_is_unavailable(self, obj: WishlistItem) -> bool:
        return not obj.product.is_purchasable


class WishlistItemCreateSerializer(serializers.Serializer):
    """Body of ``POST /wishlist/items/``: ``product_id``, or ``product``."""

    product_id = serializers.UUIDField(required=False)
    product = serializers.UUIDField(required=False)

    def validate(self, attrs):
        product_id = attrs.get("product_id") or attrs.get("product")
        if product_id is None:
            raise serializers.ValidationError({"product_id": ["This field is required."]})
        return {"product_id": product_id}


class MoveToCartSerializer(serializers.Serializer):
    quantity = serializers.IntegerField(min_value=1, max_value=10_000, default=1)


class WishlistSerializer(serializers.Serializer):
    items = WishlistItemSerializer(many=True)
    item_count = serializers.IntegerField()
    updated_at = serializers.DateTimeField()

    def to_representation(self, wishlist: Wishlist) -> dict:
        items = WishlistService.load_items(wishlist)
        return {
            "items": WishlistItemSerializer(items, many=True, context=self.context).data,
            "item_count": len(items),
            "updated_at": wishlist.updated_at.isoformat(),
        }
