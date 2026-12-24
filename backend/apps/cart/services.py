"""Cart rules. Views stay thin; everything that changes a cart is here.

A line can outlive its product's availability. It stays in the cart with
``is_unavailable`` set, and leaves the subtotal, until the customer removes
it, lowers the quantity, or the product is back.
"""
from __future__ import annotations

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction

from apps.cart.models import Cart, CartItem
from apps.products.models import Product


class CartService:

    @staticmethod
    def get_or_create_cart(user) -> Cart:
        return Cart.objects.get_or_create(user=user)[0]

    @staticmethod
    def _lock_product(product_id) -> Product:
        """Lock a product on sale, so its stock can't change under us."""
        product = (
            Product.objects.public().select_for_update(of=("self",)).filter(pk=product_id).first()
        )
        if product is None:
            raise ValidationError("This product is no longer available.")
        return product

    @staticmethod
    def _check_stock(product: Product, quantity: int) -> None:
        if product.stock_quantity < 1:
            raise ValidationError("%s is out of stock." % product.name)
        if quantity > product.stock_quantity:
            raise ValidationError(
                "Only %d of %s in stock." % (product.stock_quantity, product.name)
            )

    @classmethod
    @transaction.atomic
    def add_item(cls, cart: Cart, product_id, quantity: int = 1) -> CartItem:
        """Add a product, or raise the quantity of the line it already has."""
        if quantity < 1:
            raise ValidationError("Quantity must be at least 1.")
        product = cls._lock_product(product_id)
        item = (
            CartItem.objects.filter(cart=cart, product=product).first()
            or CartItem(cart=cart, product=product, quantity=0)
        )
        cls._check_stock(product, item.quantity + quantity)
        item.quantity += quantity
        item.is_unavailable = False
        item.save()
        return item

    @classmethod
    @transaction.atomic
    def update_item(cls, cart_item: CartItem, quantity: int) -> CartItem | None:
        """Set the quantity. Zero removes the line and returns ``None``."""
        if quantity <= 0:
            cart_item.delete()
            return None
        cls._check_stock(cls._lock_product(cart_item.product_id), quantity)
        cart_item.quantity = quantity
        cart_item.is_unavailable = False
        cart_item.save(update_fields=("quantity", "is_unavailable", "updated_at"))
        return cart_item

    @staticmethod
    def clear_cart(cart: Cart) -> int:
        """Empty the cart; returns how many lines it had."""
        return cart.items.all().delete()[0]

    @staticmethod
    def load_items(cart: Cart) -> list[CartItem]:
        """The cart's lines, newest first, with up-to-date availability."""
        products = Product.all_objects.for_cards().in_bulk(
            list(cart.items.values_list("product_id", flat=True))
        )
        items = list(cart.items.order_by("-created_at"))
        changed = []
        for item in items:
            item.product = product = products[item.product_id]
            unavailable = (
                not product.is_on_sale_to_public or item.quantity > product.stock_quantity
            )
            if unavailable != item.is_unavailable:
                item.is_unavailable = unavailable
                changed.append(item)
        CartItem.objects.bulk_update(changed, ["is_unavailable"])
        return items

    @staticmethod
    def subtotal(items: list[CartItem]) -> Decimal:
        """What the available lines cost."""
        return sum(
            (item.item_total for item in items if not item.is_unavailable),
            start=Decimal("0.00"),
        )
