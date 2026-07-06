"""``python manage.py purge_orders`` -- wipe the Order table.

Module 4 dev cleanup. Removes every ``Order`` row in the database; the
``OrderItem``/``OrderStatusHistory``/``ReturnRequest`` rows cascade via
FK so this is a single delete call.

This is intentionally destructive: there is no soft-delete, no
archive, no "are-you-really-sure" undo. Use it to reset dev/test
data between iterations.

Usage
-----
::

    python manage.py purge_orders            # prints a preview, asks y/N
    python manage.py purge_orders --confirm  # skips the prompt
    python manage.py purge_orders --confirm --keep-cancelled
"""
from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from apps.orders.models import Order


class Command(BaseCommand):
    help = (
        "Delete every Order row (and cascading OrderItem / history / "
        "ReturnRequest). Intended for dev/test resets."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--confirm",
            action="store_true",
            help="Skip the interactive confirmation prompt.",
        )
        parser.add_argument(
            "--keep-cancelled",
            action="store_true",
            help=(
                "Only delete orders whose status is not CANCELLED. "
                "Useful for keeping an audit trail of cancelled orders."
            ),
        )

    def handle(self, *args, **opts) -> None:
        qs = (
            Order.objects.filter(status__in=["RETURNED", "DELIVERED",
                                             "SHIPPED", "OUT_FOR_DELIVERY",
                                             "PROCESSING", "CONFIRMED",
                                             "PENDING_PAYMENT"])
            if opts.get("keep_cancelled")
            else Order.objects.all()
        )

        total = qs.count()
        if total == 0:
            self.stdout.write(self.style.SUCCESS(
                "No orders found -- nothing to purge.",
            ))
            return

        if not opts["confirm"]:
            confirm = input(
                f"This will delete {total} order(s) "
                f"{'(excluding CANCELLED) ' if opts['keep_cancelled'] else ''}"
                "and every cascading row. Continue? [y/N] "
            )
            if confirm.strip().lower() != "y":
                raise CommandError("Aborted.")

        # Capture order_numbers before the delete so we can log them.
        numbers = list(qs.values_list("order_number", flat=True))
        deleted, _detail = qs.delete()

        self.stdout.write(self.style.SUCCESS(
            f"Purged {deleted} row(s) across Order / OrderItem / "
            f"OrderStatusHistory / ReturnRequest."
        ))
        if numbers:
            preview = ", ".join(numbers[:5])
            suffix = "" if len(numbers) <= 5 else f" (+{len(numbers) - 5} more)"
            self.stdout.write(f"  order_numbers: {preview}{suffix}")
