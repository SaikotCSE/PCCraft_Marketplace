"""Admin dashboard endpoints: read-only, admins only.

Time series take ``?range=7d|30d|90d`` or ``?days=N``; rankings take
``?limit=N``. The queries live in ``apps.dashboard.services``.
"""
from __future__ import annotations

from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.common.permissions import IsAdmin
from apps.common.response import api_response
from apps.dashboard import services
from apps.dashboard.common import parse_limit, parse_window


class _AdminAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]


class DashboardOverviewView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_overview())


class OrdersOverTimeView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_orders_over_time(parse_window(request)))


class RevenueOverTimeView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_revenue_over_time(parse_window(request)))


class TopProductsView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        limit = parse_limit(request, default=10, ceiling=100)
        return api_response(data=services.build_top_products(limit, request))


class TopVendorsView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        limit = parse_limit(request, default=10, ceiling=100)
        return api_response(data=services.build_top_vendors(limit))


class CategoryDistributionView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_category_distribution())


class UserGrowthView(_AdminAnalyticsView):
    def get(self, request, *args, **kwargs):
        return api_response(data=services.build_user_growth(parse_window(request)))
