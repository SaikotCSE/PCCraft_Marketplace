"""Serializers for the cart app."""
from __future__ import annotations

from rest_framework import serializers

from apps.cart.models import Cart, CartItem
from apps.cart.services import CartService
from apps.products.serializers import ProductListSerializer


class CartItemSerializer(serializers.ModelSerializer):
    """One line of the cart, with the product card it shows."""

    product = ProductListSerializer(read_only=True)
    item_total = serializers.CharField(read_only=True)

    class Meta:
        model = CartItem
        fields = ("id", "product", "quantity", "is_unavailable", "item_total", "updated_at")
        read_only_fields = fields


class CartItemCreateSerializer(serializers.Serializer):
    """Body of ``POST /cart/items/``."""

    product_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, max_value=10_000, default=1)


class CartItemUpdateSerializer(serializers.Serializer):
    """Body of ``PATCH /cart/items/<id>/``. Zero removes the line."""

    quantity = serializers.IntegerField(min_value=0, max_value=10_000)


class CartSerializer(serializers.Serializer):
    """The whole cart. ``item_count`` counts units, for the navbar badge."""

    items = CartItemSerializer(many=True)
    subtotal = serializers.CharField()
    item_count = serializers.IntegerField()
    updated_at = serializers.DateTimeField()

    def to_representation(self, cart: Cart) -> dict:
        items = CartService.load_items(cart)
        return {
            "items": CartItemSerializer(items, many=True, context=self.context).data,
            "subtotal": str(CartService.subtotal(items)),
            "item_count": sum(item.quantity for item in items),
            "updated_at": max(
                [cart.updated_at, *(item.updated_at for item in items)]
            ).isoformat(),
        }
