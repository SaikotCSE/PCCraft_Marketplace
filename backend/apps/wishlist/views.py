"""Wishlist views, for signed-in customers.

    GET    /api/v1/wishlist/                            the wishlist
    DELETE /api/v1/wishlist/clear/                      empty it
    POST   /api/v1/wishlist/items/                      save a product
    DELETE /api/v1/wishlist/items/<id>/                 remove it
    POST   /api/v1/wishlist/items/<id>/move-to-cart/    optional body: quantity
"""
from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.cart.serializers import CartItemSerializer
from apps.common.permissions import IsCustomer
from apps.common.response import api_response
from apps.wishlist.models import WishlistItem
from apps.wishlist.serializers import (
    MoveToCartSerializer,
    WishlistItemCreateSerializer,
    WishlistItemSerializer,
    WishlistSerializer,
)
from apps.wishlist.services import WishlistService


class _WishlistView(APIView):
    permission_classes = (IsAuthenticated, IsCustomer)

    def _wishlist(self):
        return WishlistService.get_or_create_wishlist(self.request.user)

    def _get_item(self, item_id) -> WishlistItem:
        return get_object_or_404(
            WishlistItem.objects.select_related("wishlist__user"),
            pk=item_id,
            wishlist__user=self.request.user,
        )


class WishlistDetailView(_WishlistView):
    def get(self, request, *args, **kwargs):
        return api_response(
            data=WishlistSerializer(self._wishlist(), context={"request": request}).data,
        )


class WishlistClearView(_WishlistView):
    def delete(self, request, *args, **kwargs):
        removed = WishlistService.clear_wishlist(self._wishlist())
        return api_response(data={"removed": removed, "message": "Wishlist cleared."})


class WishlistItemListCreateView(_WishlistView):
    def post(self, request, *args, **kwargs):
        serializer = WishlistItemCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = WishlistService.add_item(self._wishlist(), **serializer.validated_data)
        return api_response(
            data=WishlistItemSerializer(item, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class WishlistItemDetailView(_WishlistView):
    def delete(self, request, item_id, *args, **kwargs):
        self._get_item(item_id).delete()
        return api_response(data={"message": "Wishlist item removed.", "id": str(item_id)})


class WishlistItemMoveToCartView(_WishlistView):
    def post(self, request, item_id, *args, **kwargs):
        item = self._get_item(item_id)
        serializer = MoveToCartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart_item = WishlistService.move_to_cart(item, **serializer.validated_data)
        return api_response(
            data=CartItemSerializer(cart_item, context={"request": request}).data,
        )
