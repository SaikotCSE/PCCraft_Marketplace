"""Figures for the admin dashboard. See ``common`` for what counts as a sale."""
from __future__ import annotations

from django.db.models import Count, F, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.accounts.models import CustomUser, UserRole, VendorProfile, VendorStatus
from apps.dashboard.common import (
    ITEM_REVENUE,
    ORDER_REVENUE,
    DateWindow,
    sold_items,
    sold_orders,
)
from apps.orders.models import Order
from apps.products.models import Product, ProductStatus
from apps.products.serializers import ProductInlineSerializer


def build_overview() -> dict:
    """The headline numbers."""
    today = {"created_at__date": timezone.localdate()}
    active = Product.objects.filter(status=ProductStatus.ACTIVE)
    vendors = VendorProfile.objects.aggregate(
        approved=Count("pk", filter=Q(status=VendorStatus.APPROVED)),
        pending=Count("pk", filter=Q(status=VendorStatus.PENDING)),
    )
    return {
        "total_users": CustomUser.objects.count(),
        "total_vendors": vendors["approved"],
        "total_products": active.count(),
        "total_orders": Order.objects.count(),
        "total_revenue": float(sold_orders().aggregate(r=ORDER_REVENUE)["r"]),
        "orders_by_status": dict(
            Order.objects.order_by().values_list("status").annotate(n=Count("pk")).order_by("-n"),
        ),
        "orders_today": Order.objects.filter(**today).count(),
        "revenue_today": float(sold_orders().filter(**today).aggregate(r=ORDER_REVENUE)["r"]),
        "pending_vendors": vendors["pending"],
        "pending_products": Product.objects.filter(status=ProductStatus.DRAFT).count(),
        "low_stock_products": active.filter(
            stock_quantity__lte=F("low_stock_threshold"),
        ).count(),
        "generated_at": timezone.now().isoformat(),
    }


def _window_payload(window: DateWindow, series: list[dict], **extra) -> dict:
    return {
        "days": window.days,
        "range": window.label,
        "from": window.start.isoformat(),
        "to": window.end.isoformat(),
        **extra,
        "series": series,
    }


def build_orders_over_time(window: DateWindow) -> dict:
    """Orders placed each day, and what the sold ones brought in."""
    placed = Order.objects.filter(**window.filter("created_at"))
    rows = (
        placed.annotate(day=TruncDate("created_at")).order_by()
        .values("day").annotate(orders=Count("id"))
    )
    revenue = {
        entry["date"]: entry["revenue"]
        for entry in build_revenue_over_time(window)["series"]
    }
    series = window.series(rows, orders=int)
    for entry in series:
        entry["revenue"] = revenue[entry["date"]]
    return _window_payload(window, series)


def build_revenue_over_time(window: DateWindow) -> dict:
    """Revenue of each day's sold orders."""
    rows = (
        sold_orders().filter(**window.filter("created_at"))
        .annotate(day=TruncDate("created_at")).order_by()
        .values("day").annotate(revenue=ORDER_REVENUE, orders=Count("id"))
    )
    series = window.series(rows, revenue=float, orders=int)
    total = round(sum(entry["revenue"] for entry in series), 2)
    return _window_payload(window, series, total=total)


def build_top_products(limit: int, request=None) -> dict:
    """The products that sold the most units."""
    rows = list(
        sold_items().filter(product__isnull=False).order_by()
        .values("product_id")
        .annotate(
            quantity_sold=Sum("quantity"),
            revenue=ITEM_REVENUE,
            orders=Count("order_id", distinct=True),
        )
        .order_by("-quantity_sold", "-revenue", "product_id")[:limit]
    )
    products = Product.all_objects.prefetch_related("images").in_bulk(
        [row["product_id"] for row in rows]
    )
    items = []
    for row in rows:
        card = ProductInlineSerializer(
            products[row["product_id"]], context={"request": request},
        ).data
        items.append({
            "product_id": row["product_id"],
            "name": card["name"],
            "slug": card["slug"],
            "image": card["primary_image"],
            "quantity_sold": row["quantity_sold"],
            "revenue": float(row["revenue"]),
            "orders": row["orders"],
        })
    return {"limit": limit, "items": items}


def build_top_vendors(limit: int) -> dict:
    """The vendors that earned the most."""
    rows = (
        sold_items().order_by()
        .values("vendor_id", "vendor__business_name", "vendor__user__email")
        .annotate(
            quantity_sold=Sum("quantity"),
            revenue=ITEM_REVENUE,
            orders=Count("order_id", distinct=True),
        )
        .order_by("-revenue", "vendor_id")[:limit]
    )
    return {
        "limit": limit,
        "items": [
            {
                "vendor_id": row["vendor_id"],
                "business_name": row["vendor__business_name"],
                "email": row["vendor__user__email"],
                "quantity_sold": row["quantity_sold"],
                "revenue": float(row["revenue"]),
                "orders": row["orders"],
            }
            for row in rows
        ],
    }


def build_category_distribution() -> dict:
    """How many active products each category has."""
    rows = (
        Product.objects.filter(status=ProductStatus.ACTIVE).order_by()
        .values("category_id", "category__name")
        .annotate(products=Count("id"))
        .order_by("-products", "category__name")
    )
    return {
        "items": [
            {
                "category_id": row["category_id"],
                "name": row["category__name"],
                "products": row["products"],
            }
            for row in rows
        ],
    }


def build_user_growth(window: DateWindow) -> dict:
    """Sign-ups per day, and how many accounts there are of each kind."""
    rows = (
        CustomUser.objects.filter(**window.filter("date_joined"))
        .annotate(day=TruncDate("date_joined")).order_by()
        .values("day").annotate(users=Count("id"))
    )
    by_role = dict(
        CustomUser.objects.order_by().values_list("role").annotate(n=Count("id"))
    )
    return _window_payload(
        window,
        window.series(rows, users=int),
        by_role={str(role): by_role.get(role, 0) for role in UserRole.values},
    )
