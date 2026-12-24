"""Figures for a vendor's own dashboard.

Sales are counted per order line, so an order shared by several vendors
gives each their own part. See ``common`` for what counts as a sale.
"""
from __future__ import annotations

from django.db.models import Count, F, PositiveIntegerField, Q, Sum
from django.db.models.functions import Greatest, TruncDate
from django.utils import timezone

from apps.accounts.models import VendorProfile
from apps.dashboard.common import ITEM_REVENUE, DateWindow, sold_items
from apps.orders.models import (
    OrderItem,
    OrderItemStatus,
    OrderStatus,
    PaymentMethod,
    ReturnRequest,
    ReturnStatus,
)
from apps.products.models import Product, ProductStatus
from apps.products.serializers import ProductInlineSerializer

_CLOSED_RETURNS = (ReturnStatus.REJECTED, ReturnStatus.REFUNDED)

_CATEGORY_PIE_LIMIT = 8
"""Most slices the pie chart gets; the smallest merge into "Other"."""


def build_overview(vendor: VendorProfile) -> dict:
    """The headline numbers.

    ``pending_orders`` are orders with a line still to be sent, leaving out
    online orders that aren't paid yet. ``shipped_orders`` are those with a
    line on its way.
    """
    products = Product.objects.filter(vendor=vendor).aggregate(
        total=Count("pk"),
        active=Count("pk", filter=Q(status=ProductStatus.ACTIVE)),
    )
    unsent = Q(
        item_status__in=(OrderItemStatus.CONFIRMED, OrderItemStatus.PROCESSING),
    ) & (~Q(order__status=OrderStatus.PENDING_PAYMENT) | Q(order__payment_method=PaymentMethod.COD))
    orders = OrderItem.objects.filter(vendor=vendor).aggregate(
        total=Count("order_id", distinct=True),
        pending=Count("order_id", distinct=True, filter=unsent),
        shipped=Count(
            "order_id", distinct=True, filter=Q(item_status=OrderItemStatus.SHIPPED),
        ),
    )
    sales = sold_items().filter(vendor=vendor)
    month_start = timezone.localdate().replace(day=1)
    return {
        "total_products": products["total"],
        "active_products": products["active"],
        "total_orders": orders["total"],
        "pending_orders": orders["pending"],
        "shipped_orders": orders["shipped"],
        "total_revenue_all_time": float(sales.aggregate(r=ITEM_REVENUE)["r"]),
        "revenue_this_month": float(
            sales.filter(order__created_at__date__gte=month_start)
            .aggregate(r=ITEM_REVENUE)["r"]
        ),
        "active_returns": ReturnRequest.objects.filter(order_item__vendor=vendor)
        .exclude(status__in=_CLOSED_RETURNS).count(),
        "low_stock_products_count": _low_stock_products(vendor).count(),
    }


def build_revenue_over_time(vendor: VendorProfile, window: DateWindow) -> list[dict]:
    """``[{date, revenue, order_count}]``, one entry per day."""
    rows = (
        sold_items().filter(vendor=vendor, **window.filter("order__created_at"))
        .annotate(day=TruncDate("order__created_at")).order_by()
        .values("day")
        .annotate(revenue=ITEM_REVENUE, order_count=Count("order_id", distinct=True))
    )
    return window.series(rows, revenue=float, order_count=int)


def build_top_products(vendor: VendorProfile, limit: int, request=None) -> list[dict]:
    """The vendor's best earners, with their stock."""
    rows = list(
        sold_items().filter(vendor=vendor, product__isnull=False).order_by()
        .values("product_id")
        .annotate(total_sold=Sum("quantity"), revenue=ITEM_REVENUE)
        .order_by("-revenue", "product_id")[:limit]
    )
    products = Product.all_objects.prefetch_related("images").in_bulk(
        [row["product_id"] for row in rows]
    )
    result = []
    for row in rows:
        product = products[row["product_id"]]
        card = ProductInlineSerializer(product, context={"request": request}).data
        result.append({
            "product_id": product.pk,
            "slug": product.slug,
            "name": product.name,
            "primary_image": card["primary_image"] or "",
            "total_sold": row["total_sold"],
            "revenue": float(row["revenue"]),
            "current_stock": product.stock_quantity,
        })
    return result


def build_low_stock(vendor: VendorProfile) -> list[dict]:
    """Active products to restock, emptiest first."""
    return [
        {
            "product_id": row["id"],
            "slug": row["slug"],
            "name": row["name"],
            "stock_quantity": row["stock_quantity"],
            "low_stock_threshold": row["threshold"],
        }
        for row in _low_stock_products(vendor)
        .order_by("stock_quantity", "name")
        .values("id", "slug", "name", "stock_quantity", "threshold")
    ]


def _low_stock_products(vendor: VendorProfile):
    """At or below the product's threshold or the store's, whichever is higher."""
    return (
        Product.objects.filter(vendor=vendor, status=ProductStatus.ACTIVE)
        .annotate(threshold=Greatest(
            F("low_stock_threshold"), F("vendor__low_stock_threshold"),
            output_field=PositiveIntegerField(),
        ))
        .filter(stock_quantity__lte=F("threshold"))
    )


def build_category_breakdown(vendor: VendorProfile, window: DateWindow) -> list[dict]:
    """``[{name, category_id, units, revenue, percentage}]``, largest first."""
    rows = list(
        sold_items().filter(vendor=vendor, **window.filter("order__created_at"))
        .order_by()
        .values(category_id=F("product__category_id"), name=F("product__category__name"))
        .annotate(units=Sum("quantity"), revenue=ITEM_REVENUE)
        .filter(revenue__gt=0)
        .order_by("-revenue")
    )
    if len(rows) > _CATEGORY_PIE_LIMIT:
        tail = rows[_CATEGORY_PIE_LIMIT - 1:]
        rows = rows[:_CATEGORY_PIE_LIMIT - 1] + [{
            "category_id": None,
            "name": "Other",
            "units": sum(row["units"] for row in tail),
            "revenue": sum(row["revenue"] for row in tail),
        }]
    total = sum(row["revenue"] for row in rows)
    return [
        {
            "name": row["name"] or "Uncategorised",
            "category_id": row["category_id"],
            "units": row["units"],
            "revenue": float(row["revenue"]),
            "percentage": round(float(row["revenue"] / total * 100), 1),
        }
        for row in rows
    ]
