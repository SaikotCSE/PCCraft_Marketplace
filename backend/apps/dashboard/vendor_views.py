"""A vendor's own dashboard: read-only, approved vendors only.

The queries live in ``apps.dashboard.vendor_services``.
"""
from __future__ import annotations

from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.common.permissions import IsApprovedVendor
from apps.common.response import api_response
from apps.dashboard import vendor_services as services
from apps.dashboard.common import parse_limit, parse_window


class _VendorAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, IsApprovedVendor]


class VendorOverviewView(_VendorAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_overview(request.user.vendor_profile))


class VendorRevenueOverTimeView(_VendorAnalyticsView):
    """``?range=7d|30d|90d``"""

    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_revenue_over_time(
            request.user.vendor_profile, parse_window(request),
        ))


class VendorTopProductsView(_VendorAnalyticsView):
    """``?limit=5``"""

    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_top_products(
            request.user.vendor_profile,
            parse_limit(request, default=5, ceiling=20),
            request,
        ))


class VendorLowStockView(_VendorAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_low_stock(request.user.vendor_profile))


class VendorCategoryBreakdownView(_VendorAnalyticsView):
    """``?range=7d|30d|90d``"""

    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_category_breakdown(
            request.user.vendor_profile, parse_window(request),
        ))
