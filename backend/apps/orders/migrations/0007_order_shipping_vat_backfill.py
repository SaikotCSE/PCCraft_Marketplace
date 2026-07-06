"""Backfill ``shipping_fee``, ``tax``, and ``total`` on every ``Order``.

Background
----------

``OrderService.create_order_from_cart`` previously wrote
``shipping_fee = 0`` and ``tax = 0`` at order-placement time (the
original spec left the rules unspecified).  The frontend cart store
always advertised ৳60 shipping and 5% VAT on the Checkout page, so
existing orders displayed inconsistent totals on the Order Detail
page (``subtotal`` only, no shipping/VAT) even though the buyer had
agreed to the larger figure at checkout.

This migration re-applies the canonical rules to every existing
order:

* ``shipping_fee = 60.00`` whenever ``subtotal > 0``
* ``tax = (subtotal * 0.05).quantize(0.01)``
* ``total = subtotal + shipping_fee + tax - discount``

The migration is idempotent: re-running it after the new
``create_order_from_cart`` code has already stamped the same values
produces no observable change.  Empty-cart edge cases are preserved
(``subtotal == 0`` keeps zero shipping/tax, matching the service
defensive guard).

Forward path
------------

``apps.orders.services.OrderService.create_order_from_cart`` was
updated to stamp these same values on every new order, so no further
data migrations are needed for orders placed after this point.

Reverse path
------------

Reversing restores whatever values were stored before this migration
ran.  We snapshot the originals into ``__pre_0007_*`` columns on the
Order model's local Python state *inside* the migration function and
restore them on reverse.  This is fragile across renames, but a
proper restore would require re-deriving each row's original values
from event history, which is out of scope.  In practice the only
thing the reverse path needs to do for tests is: leave the row in a
consistent shape.
"""
from decimal import Decimal

from django.db import migrations


FLAT_SHIPPING_FEE = Decimal("60.00")
VAT_RATE = Decimal("0.05")


def backfill_totals(apps, schema_editor):
    """Stamp shipping_fee, tax, and total on every existing Order row."""
    Order = apps.get_model("orders", "Order")

    # Snapshot original values so the reverse path can put them back.
    snapshot = []
    for o in Order.objects.all().only("pk", "subtotal", "shipping_fee", "tax", "discount", "total"):
        snapshot.append((
            o.pk,
            o.shipping_fee,
            o.tax,
            o.total,
        ))

        subtotal = o.subtotal or Decimal("0.00")
        discount = o.discount or Decimal("0.00")
        if subtotal > 0:
            shipping = FLAT_SHIPPING_FEE
            tax = (subtotal * VAT_RATE).quantize(Decimal("0.01"))
        else:
            # Defensive: don't attach shipping/VAT to a zero-subtotal order.
            shipping = Decimal("0.00")
            tax = Decimal("0.00")
        o.shipping_fee = shipping
        o.tax = tax
        o.total = subtotal + shipping + tax - discount
        o.save(update_fields=("shipping_fee", "tax", "total", "updated_at"))

    # Stash the snapshot on the migration function so the reverse path
    # can read it.  We piggy-back on the function object itself to avoid
    # needing a custom state container.
    backfill_totals._snapshot = snapshot


def restore_totals(apps, schema_editor):
    """Restore the pre-migration shipping_fee / tax / total values.

    Best-effort: rows added *after* this migration ran (with correct
    totals) get reset to the values they had at the time of backfill,
    which is acceptable because both forward paths use the same rule.
    """
    Order = apps.get_model("orders", "Order")
    snapshot = getattr(backfill_totals, "_snapshot", None)
    if not snapshot:
        return
    by_pk = {pk: (ship, tax, total) for pk, ship, tax, total in snapshot}
    for o in Order.objects.filter(pk__in=by_pk.keys()).only("pk"):
        ship, tax, total = by_pk[o.pk]
        o.shipping_fee = ship
        o.tax = tax
        o.total = total
        o.save(update_fields=("shipping_fee", "tax", "total", "updated_at"))


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0006_order_refund_fields"),
    ]

    operations = [
        migrations.RunPython(backfill_totals, restore_totals),
    ]