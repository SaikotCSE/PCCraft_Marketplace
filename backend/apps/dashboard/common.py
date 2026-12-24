"""What the admin and vendor dashboards share: what counts as a sale, and dates.

Money that came in and stayed counts as revenue:

* An order counts once it is confirmed, so unpaid online orders and
  cancelled orders don't.
* Cancelled lines, and lines returned and refunded, don't count.
* Whole-order revenue is the total minus what was refunded.

Days are calendar days in the project's time zone.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import DecimalField, F, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.orders.models import (
    Order,
    OrderItem,
    OrderItemStatus,
    OrderStatus,
    ReturnStatus,
)

_MONEY = DecimalField(max_digits=14, decimal_places=2)
_UNSOLD = (OrderStatus.PENDING_PAYMENT, OrderStatus.CANCELLED)

ORDER_REVENUE = Coalesce(
    Sum(F("total") - F("refunded_amount"), output_field=_MONEY),
    Value(Decimal("0")),
    output_field=_MONEY,
)
ITEM_REVENUE = Coalesce(
    Sum(F("unit_price") * F("quantity"), output_field=_MONEY),
    Value(Decimal("0")),
    output_field=_MONEY,
)

RANGES = {"7d": 7, "30d": 30, "90d": 90}
DEFAULT_RANGE = "30d"
MAX_DAYS = 365


def sold_orders():
    return Order.objects.exclude(status__in=_UNSOLD)


def sold_items():
    return (
        OrderItem.objects.exclude(order__status__in=_UNSOLD)
        .exclude(item_status=OrderItemStatus.CANCELLED)
        .exclude(return_request__status=ReturnStatus.REFUNDED)
    )


@dataclass(frozen=True)
class DateWindow:
    """``days`` calendar days ending today, both ends included."""

    days: int
    label: str

    @property
    def end(self) -> date:
        return timezone.localdate()

    @property
    def start(self) -> date:
        return self.end - timedelta(days=self.days - 1)

    def filter(self, field: str) -> dict:
        """Lookup arguments that keep rows whose ``field`` is in the window."""
        return {f"{field}__date__gte": self.start, f"{field}__date__lte": self.end}

    def series(self, rows, **fields) -> list[dict]:
        """One entry per day, zeros included, so charts don't skip days.

        ``rows`` have a ``day``; ``fields`` maps each output key to the
        function that converts it.
        """
        by_day = {row["day"]: row for row in rows}
        return [
            {
                "date": day.isoformat(),
                **{key: convert(by_day.get(day, {}).get(key) or 0)
                   for key, convert in fields.items()},
            }
            for day in (self.start + timedelta(days=i) for i in range(self.days))
        ]


def parse_window(request) -> DateWindow:
    """Read ``?range=7d|30d|90d`` or ``?days=N``. Anything else means 30 days."""
    label = (request.query_params.get("range") or "").strip().lower()
    if label in RANGES:
        return DateWindow(RANGES[label], label)
    try:
        days = int(request.query_params.get("days") or "")
    except ValueError:
        return DateWindow(RANGES[DEFAULT_RANGE], DEFAULT_RANGE)
    days = max(1, min(days, MAX_DAYS))
    return DateWindow(days, f"{days}d")


def parse_limit(request, default: int, ceiling: int) -> int:
    try:
        limit = int(request.query_params.get("limit") or default)
    except ValueError:
        limit = default
    return max(1, min(limit, ceiling))
