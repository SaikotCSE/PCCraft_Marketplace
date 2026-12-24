"""Wishlist rules."""
from __future__ import annotations

from django.core.exceptions import ValidationError
from django.db import transaction

from apps.cart.models import CartItem
from apps.cart.services import CartService
from apps.products.models import Product
from apps.wishlist.models import Wishlist, WishlistItem


class WishlistService:

    @staticmethod
    def get_or_create_wishlist(user) -> Wishlist:
        return Wishlist.objects.get_or_create(user=user)[0]

    @staticmethod
    def add_item(wishlist: Wishlist, product_id) -> WishlistItem:
        """Save a product for later. Adding it twice changes nothing."""
        product = Product.objects.public().for_cards().filter(pk=product_id).first()
        if product is None:
            raise ValidationError("This product is no longer available.")
        return WishlistItem.objects.get_or_create(wishlist=wishlist, product=product)[0]

    @staticmethod
    def clear_wishlist(wishlist: Wishlist) -> int:
        return wishlist.items.all().delete()[0]

    @staticmethod
    def load_items(wishlist: Wishlist) -> list[WishlistItem]:
        """The saved products, newest first."""
        products = Product.all_objects.for_cards().in_bulk(
            list(wishlist.items.values_list("product_id", flat=True))
        )
        items = list(wishlist.items.order_by("-created_at"))
        for item in items:
            item.product = products[item.product_id]
        return items

    @staticmethod
    @transaction.atomic
    def move_to_cart(item: WishlistItem, quantity: int = 1) -> CartItem:
        """Move a product to the cart. If it can't be added, it stays here."""
        cart = CartService.get_or_create_cart(item.wishlist.user)
        cart_item = CartService.add_item(cart, item.product_id, quantity)
        item.delete()
        return cart_item
