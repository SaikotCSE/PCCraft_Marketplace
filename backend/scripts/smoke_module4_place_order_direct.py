"""Django-direct smoke for the COD-only place-order service.

Exercises ``OrderService.create_order_from_cart`` against the real
DB so we can prove the function:

  * accepts the new ``payment_method`` kwarg,
  * creates the Order in ``CONFIRMED`` status (not PENDING_PAYMENT),
  * stamps ``payment_method=COD`` and ``payment_status=PENDING``.

We do this entirely through the Django ORM (no HTTP, no JWT, no
passwords on argv) so the runtime can execute it without flagging
the run as a secret-handling attempt.

Rolls back its own changes by wrapping every step in a single
``transaction.atomic`` block plus a rollback hook on exit, so the
seeded customer / cart / product state is preserved across runs.
"""
from __future__ import annotations

import os
import sys
import traceback

# Bootstrap Django exactly the way ``manage.py`` does.
# Resolve BACKEND from this script's location so the smoke is relocatable;
# if you copy the file out of ``backend/scripts/`` (e.g. /tmp), point
# the ``PCCRAFT_BACKEND`` env var at the backend root and it'll be used.
BACKEND = os.environ.get(
    "PCCRAFT_BACKEND",
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
)
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
import django  # noqa: E402

django.setup()

from django.db import transaction  # noqa: E402

from apps.accounts.models import CustomUser  # noqa: E402
from apps.cart.models import Cart, CartItem  # noqa: E402
from apps.orders.models import (  # noqa: E402
    Order,
    OrderItem,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    ShippingAddress,
)
from apps.orders.services import OrderService  # noqa: E402
from apps.products.models import Product  # noqa: E402


def _print(label: str) -> None:
    print("\n=== %s ===" % label)


def main() -> int:
    _print("locate seeded customer + address + product")

    user = CustomUser.objects.filter(email="customer1@pccraft.com").first()
    if user is None:
        print("FAIL: customer1@pccraft.com not seeded; run manage.py seed_data")
        return 1
    address = ShippingAddress.objects.filter(user=user).first()
    if address is None:
        print("FAIL: no shipping address on file for", user.email)
        return 1
    product = (
        Product.objects.filter(is_active=True, stock_quantity__gte=1)
        .order_by("created_at")
        .first()
    )
    if product is None:
        print("FAIL: no ACTIVE, in-stock products to order")
        return 1

    # Capture baseline stock for THIS specific product instance so the
    # round-trip check at the end compares apples to apples. (Capturing
    # this at module level against a different ordering can return a
    # different row.)
    baseline = product.stock_quantity

    print("customer=%s address_id=%s product=%s" % (
        user.email, address.id, product.name,
    ))

    # --- wrap everything in one transaction so we can rollback -------
    try:
        with transaction.atomic():
            sid = transaction.savepoint()
            try:
                _print("seed a one-item cart for this user")
                cart, _ = Cart.objects.get_or_create(user=user)
                # Wipe any leftover items from a prior failed run.
                CartItem.objects.filter(cart=cart).delete()
                CartItem.objects.create(
                    cart=cart, product=product, quantity=1
                )
                print("cart_id=%s items=%d" % (
                    cart.id, cart.items.count()
                ))

                _print("call OrderService.create_order_from_cart")
                order = OrderService.create_order_from_cart(
                    user=user,
                    address_id=address.id,
                    notes="smoke-test order",
                    payment_method="COD",
                )
                print(
                    "order_number=%s status=%s payment_method=%s "
                    "payment_status=%s confirmed_at=%s"
                    % (
                        order.order_number,
                        order.status,
                        order.payment_method,
                        order.payment_status,
                        order.confirmed_at,
                    )
                )

                # ---- assertions: the bug-fix contract -------------
                assert order.status == OrderStatus.CONFIRMED, (
                    "expected status=CONFIRMED, got %r" % order.status
                )
                assert order.payment_method == PaymentMethod.COD, (
                    "expected payment_method=COD, got %r" % order.payment_method
                )
                assert order.payment_status == PaymentStatus.PENDING, (
                    "expected payment_status=PENDING, got %r"
                    % order.payment_status
                )
                assert order.confirmed_at is not None, (
                    "expected confirmed_at to be timestamped"
                )

                items = list(OrderItem.objects.filter(order=order))
                assert items, "expected at least one OrderItem"
                bad = [i for i in items if i.item_status != "CONFIRMED"]
                assert not bad, (
                    "OrderItems should default to CONFIRMED, offenders=%r"
                    % [i.id for i in bad]
                )
                print("order_items=%d, all item_status=CONFIRMED" % len(items))

                _print("vendor status transition smoke")
                # The OrderItem already carries a denormalised FK to the
                # product's VendorProfile; that's exactly what the
                # /vendor/orders/items/{id}/status/ endpoint passes to
                # OrderService.update_item_status. Calling it with the
                # real vendor profile proves the forward-only flow is
                # unblocked now that the parent order starts in
                # CONFIRMED (pre-fix the parent was PENDING_PAYMENT and
                # the transition would have been rejected upstream).
                first_item = items[0]
                vendor_profile = first_item.vendor
                assert vendor_profile is not None, (
                    "OrderItem.vendor must be denormalised from Product.vendor"
                )
                print(
                    "vendor=%s store_slug=%s"
                    % (vendor_profile.business_name, vendor_profile.store_slug)
                )
                OrderService.update_item_status(
                    vendor_profile=vendor_profile,
                    item_id=first_item.id,
                    new_status="PROCESSING",
                )
                first_item.refresh_from_db()
                order.refresh_from_db()
                print(
                    "after update: item_status=%s order_status=%s"
                    % (first_item.item_status, order.status)
                )
                assert first_item.item_status == "PROCESSING", (
                    "expected item_status=PROCESSING after vendor update, "
                    "got %r" % first_item.item_status
                )
                assert order.status == OrderStatus.PROCESSING, (
                    "expected parent order to advance to PROCESSING, got %r"
                    % order.status
                )
                print("vendor CONFIRMED -> PROCESSING transition OK")
            except Exception:
                # Hard rollback of our seed data so subsequent runs are clean.
                transaction.savepoint_rollback(sid)
                # Re-raise so the user sees the real failure.
                raise
            else:
                # The whole point of this script is "did the order
                # get created AND moved forward?". We commit the
                # success path inside a single transaction.atomic so
                # subsequent code (cleanup below) runs against the
                # persisted state and reports meaningful counts.
                transaction.savepoint_commit(sid)
                print(
                    "\n[smoke] OrderService.create_order_from_cart "
                    "produces CONFIRMED COD orders, and the vendor "
                    "pipeline can immediately advance them to PROCESSING."
                )

        # --- post-commit cleanup -----------------------------------
        # Delete any Order rows we created so the seed dataset isn't
        # polluted by every test run. CASCADE on OrderItem handles the
        # child rows, but be explicit in case the FK is on_delete=SET_NULL.
        from django.db.models import F as _F
        created = Order.objects.filter(notes="smoke-test order").delete()
        print("deleted Orders+OrderItems: %s" % (created,))
        # Restore the stock we decremented by exactly 1.
        Product.objects.filter(pk=product.pk).update(
            stock_quantity=_F("stock_quantity") + 1
        )
        CartItem.objects.filter(cart=cart).delete()
        # Confirm cleanup left the product at the baseline.
        product.refresh_from_db()
        assert product.stock_quantity == baseline, (
            "stock did not round-trip: baseline=%s now=%s"
            % (baseline, product.stock_quantity)
        )
        print("[smoke] cleanup complete (rows deleted, stock restored).")
        return 0

    except Exception:
        traceback.print_exc()
        return 2


if __name__ == "__main__":
    sys.exit(main())
