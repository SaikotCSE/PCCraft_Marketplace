"""Cart views, for signed-in customers.

    GET    /api/v1/cart/              the cart, checked against current stock
    DELETE /api/v1/cart/              empty it (also DELETE /cart/clear/)
    POST   /api/v1/cart/items/        add a product: product_id, quantity
    PATCH  /api/v1/cart/items/<id>/   set the quantity; 0 removes the line
    DELETE /api/v1/cart/items/<id>/   remove a line
"""
from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.cart.models import CartItem
from apps.cart.serializers import (
    CartItemCreateSerializer,
    CartItemSerializer,
    CartItemUpdateSerializer,
    CartSerializer,
)
from apps.cart.services import CartService
from apps.common.permissions import IsCustomer
from apps.common.response import api_response


class _CartView(APIView):
    permission_classes = (IsAuthenticated, IsCustomer)

    def _item_response(self, item: CartItem, **kwargs):
        context = {"request": self.request}
        return api_response(data=CartItemSerializer(item, context=context).data, **kwargs)


class CartClearView(_CartView):
    def delete(self, request, *args, **kwargs):
        removed = CartService.clear_cart(CartService.get_or_create_cart(request.user))
        return api_response(data={"removed": removed, "message": "Cart cleared."})


class CartDetailView(CartClearView):
    def get(self, request, *args, **kwargs):
        cart = CartService.get_or_create_cart(request.user)
        return api_response(data=CartSerializer(cart, context={"request": request}).data)


class CartItemListCreateView(_CartView):
    def post(self, request, *args, **kwargs):
        serializer = CartItemCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = CartService.add_item(
            CartService.get_or_create_cart(request.user), **serializer.validated_data,
        )
        return self._item_response(item, status=status.HTTP_201_CREATED)


class CartItemDetailView(_CartView):
    def _get_item(self, item_id) -> CartItem:
        return get_object_or_404(CartItem, pk=item_id, cart__user=self.request.user)

    def patch(self, request, item_id, *args, **kwargs):
        item = self._get_item(item_id)
        serializer = CartItemUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = CartService.update_item(item, serializer.validated_data["quantity"])
        if item is None:
            return api_response(data={"message": "Cart item removed.", "id": str(item_id)})
        return self._item_response(item)

    def delete(self, request, item_id, *args, **kwargs):
        self._get_item(item_id).delete()
        return api_response(data={"message": "Cart item removed.", "id": str(item_id)})
