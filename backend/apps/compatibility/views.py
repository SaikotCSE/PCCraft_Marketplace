"""Views for the compatibility / PC Builder domain (Module 8).

Endpoint layout per ``PCCraft_Master_Spec_v4.md`` Module 8 / §2.10:

The same URL set is exposed under both prefixes so the spec's
canonical paths (``/api/v1/builds/``) and the in-tree prefix
(``/api/v1/compatibility/builds/``) both resolve:

* ``GET    /rules/``             -- admin only, list compatibility rules
* ``POST   /rules/``             -- admin only, create rule
* ``GET    /rules/<id>/``        -- admin only, retrieve rule
* ``PATCH  /rules/<id>/``        -- admin only, update rule
* ``DELETE /rules/<id>/``        -- admin only, delete rule
* ``POST   /check/``             -- public, run rule engine against slots
* ``POST   /fit/``               -- public, would these products fit a build
* ``GET    /products/<slot>/``   -- public, list compatible products
                                     for slot. Query keys per spec §2.10:
                                     ``cpu_id, mobo_id, ram1_id, ram2_id,
                                     gpu_id, psu_id, case_id, cooler_id,
                                     ssd1_id, ssd2_id, hdd_id, search``.
                                     Legacy ``?selected=<slot>:<id>``
                                     form is also accepted.
* ``GET    /builds/``            -- authenticated, list user's builds
                                     (spec §2.10: "On login: auto-POST
                                     to /api/v1/builds/")
* ``POST   /builds/``            -- authenticated, create or replace a build
* ``GET    /builds/<id>/``       -- owner or admin, retrieve build
* ``PATCH  /builds/<id>/``       -- owner or admin, update build slots
* ``DELETE /builds/<id>/``       -- owner or admin, delete build
* ``GET    /builds/share/<token>/`` -- public if ``is_public=True``
* ``GET    /attributes/``        -- admin only
* ``POST   /attributes/``        -- admin only
* ``GET    /attributes/<id>/``   -- admin only
* ``PATCH  /attributes/<id>/``   -- admin only
* ``DELETE /attributes/<id>/``   -- admin only

All responses use the standard envelope defined in
:mod:`apps.common.response`.
"""
from __future__ import annotations

import uuid
from decimal import Decimal

from django.db import transaction
from django.db.models import ProtectedError
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.generics import (
    ListAPIView,
    ListCreateAPIView,
    RetrieveUpdateDestroyAPIView,
)
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.views import APIView

from apps.common.pagination import StandardResultsPagination
from apps.common.permissions import IsAdmin
from apps.common.request import query_text, query_uuid
from apps.common.response import APIResponse, api_response
from apps.compatibility.models import (
    BuildStatus,
    CompatibilityAttribute,
    CompatibilityRule,
    PCBuild,
    PCBuildItem,
    PCBuildSlot,
)
from apps.compatibility.serializers import (
    CompatibilityAttributeSerializer,
    CompatibilityCheckRequestSerializer,
    CompatibilityRuleSerializer,
    FitRequestSerializer,
    PCBuildReadSerializer,
    PCBuildWriteSerializer,
    evaluate_build,
    resolve_slots,
)
from apps.compatibility.services import REQUIRED_SLOTS, CompatibilityService
from apps.products.models import Product
from apps.products.serializers import ProductListSerializer


# ====================================================================
# Rules + Attributes (admin)
# ====================================================================
class _EnvelopeMixin:
    """Admin-only CRUD whose single-object responses use the envelope."""

    permission_classes = [IsAdmin]

    def finalize_response(self, request, response, *args, **kwargs):
        plain = not isinstance(response, APIResponse)
        if plain and not response.exception and request.method in ("POST", "PATCH", "PUT"):
            response = api_response(data=response.data, status=response.status_code)
        return super().finalize_response(request, response, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        return api_response(data=self.get_serializer(self.get_object()).data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        pk = instance.pk
        try:
            instance.delete()
        except ProtectedError as exc:
            raise ValidationError(
                "This attribute is used by a rule. Delete the rule first."
            ) from exc
        return api_response(data={"id": pk}, message="Deleted.")


class CompatibilityAttributeListCreateView(_EnvelopeMixin, ListCreateAPIView):
    # ``all_objects``: rows that are switched off must stay reachable, or
    # nobody could switch them on again.
    queryset = CompatibilityAttribute.all_objects.order_by("name")
    serializer_class = CompatibilityAttributeSerializer
    pagination_class = StandardResultsPagination


class CompatibilityAttributeDetailView(_EnvelopeMixin, RetrieveUpdateDestroyAPIView):
    queryset = CompatibilityAttribute.all_objects.all()
    serializer_class = CompatibilityAttributeSerializer


_RULES = CompatibilityRule.all_objects.select_related(
    "category_a__parent", "category_b__parent", "attribute_a", "attribute_b",
).order_by("rule_name")


class RuleListCreateView(_EnvelopeMixin, ListCreateAPIView):
    queryset = _RULES
    serializer_class = CompatibilityRuleSerializer
    pagination_class = StandardResultsPagination


class RuleDetailView(_EnvelopeMixin, RetrieveUpdateDestroyAPIView):
    queryset = _RULES
    serializer_class = CompatibilityRuleSerializer


# ====================================================================
# Public compatibility check
# ====================================================================
class CompatibilityCheckView(APIView):
    """``POST /check/`` -- check a build without saving it.

    Answers with ``{slots, results, wattage, total_price}``. ``slots`` holds
    the product cards, so a browser that stored only ids can redraw a build
    with this one call.
    """

    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = CompatibilityCheckRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return api_response(data=evaluate_build(
            serializer.validated_data["slots"], {"request": request},
        ))


class CompatibilityFitView(APIView):
    """``POST /fit/`` -- would these products fit a build?

    Lets the shop mark each product card. The answer maps product ids to
    ``{"status", "message"}`` and leaves out products no rule can judge.
    """

    permission_classes = [AllowAny]
    serializer_class = FitRequestSerializer

    def post(self, request):
        serializer = FitRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        products = Product.objects.public().filter(
            pk__in=serializer.validated_data["products"],
        ).select_related("category__parent")
        verdicts = CompatibilityService.check_fit(
            products, serializer.validated_data["slots"],
        )
        return api_response(data={
            str(pk): {"status": result.status, "message": result.message}
            for pk, result in verdicts.items()
        })


# ====================================================================
# Compatible products for a slot
# ====================================================================
class CompatibleProductsView(ListAPIView):
    """``GET /products/<slot>/`` -- list products that fit a build.

    Slot is one of the 11 ``PCBuildSlot`` values.

    Per spec §2.10, the request takes one query key per already-filled
    slot, named after the slot::

        GET /products/CPU/?cpu_id=...&mobo_id=...&gpu_id=...&psu_id=...
        GET /products/CASE/?cpu_id=...&mobo_id=...&case_id=...
        ...

    The full set of accepted keys is ``cpu_id, mobo_id, ram1_id,
    ram2_id, gpu_id, psu_id, case_id, cooler_id, ssd1_id, ssd2_id,
    hdd_id`` plus an optional ``search`` substring on product /
    brand name. A legacy ``?selected=<slot>:<product_id>`` form is
    also accepted for back-compat.
    """

    queryset = Product.objects.none()  # for the API docs; see get_queryset
    permission_classes = [AllowAny]
    pagination_class = StandardResultsPagination

    # Spec §2.10 — slot-key → query-key translation. The frontend uses
    # the slot-key form to build the request; we translate it here.
    SLOT_QUERY_KEYS = {
        PCBuildSlot.CPU: "cpu_id",
        PCBuildSlot.MOBO: "mobo_id",
        PCBuildSlot.RAM_1: "ram1_id",
        PCBuildSlot.RAM_2: "ram2_id",
        PCBuildSlot.GPU: "gpu_id",
        PCBuildSlot.PSU: "psu_id",
        PCBuildSlot.CASE: "case_id",
        PCBuildSlot.COOLER: "cooler_id",
        PCBuildSlot.SSD_1: "ssd1_id",
        PCBuildSlot.SSD_2: "ssd2_id",
        PCBuildSlot.HDD: "hdd_id",
    }

    serializer_class = ProductListSerializer

    def get_queryset(self):
        slot = self.kwargs["slot"].upper()
        if slot not in PCBuildSlot.values:
            raise NotFound(
                "Unknown slot: %s. Valid slots: %s" % (slot, ", ".join(PCBuildSlot.values))
            )
        return CompatibilityService.get_compatible_products(
            slot,
            self._parse_selected(),
            search=query_text(self.request, "search"),
        )

    def _parse_selected(self) -> dict:
        """The parts already chosen, from ``?cpu_id=`` or ``?selected=CPU:<id>``."""
        ids = {}
        for entry in self.request.query_params.getlist("selected"):
            slot, _, pid = entry.partition(":")
            try:
                ids[slot.strip().upper()] = str(uuid.UUID(pid.strip()))
            except ValueError as exc:
                raise ValidationError({"selected": ["Use SLOT:<product id>."]}) from exc
        for slot, key in self.SLOT_QUERY_KEYS.items():
            pid = query_uuid(self.request, key)
            if pid:
                ids[slot] = pid
        return resolve_slots(ids, strict=False)


# ====================================================================
# Builds (user-owned)
# ====================================================================
def _builds():
    return PCBuild.objects.prefetch_related(PCBuildReadSerializer.prefetch())


@transaction.atomic
def _save_build(serializer: PCBuildWriteSerializer, **extra) -> PCBuild:
    """Create or update a build, replacing its parts when ``slots`` was sent."""
    slot_map = serializer.validated_data.pop("slots", None)
    build = serializer.save(**extra)
    if slot_map is not None:
        build.items.all().delete()
        PCBuildItem.objects.bulk_create(
            PCBuildItem(build=build, slot=slot, product=part)
            for slot, part in slot_map.items()
            if part is not None
        )
        build.status = (
            BuildStatus.COMPLETE
            if all(slot_map.get(slot) for slot in REQUIRED_SLOTS)
            else BuildStatus.DRAFT
        )
        build.total_price = sum(
            (part.effective_price for part in slot_map.values() if part), start=Decimal("0"),
        )
        build.save(update_fields=["status", "total_price", "updated_at"])
    return _builds().get(pk=build.pk)


class PCBuildListCreateView(APIView):
    """List (GET) or create (POST) PC builds for the authenticated user."""

    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(
            _builds().filter(user=request.user).order_by("-updated_at"), request, view=self,
        )
        serializer = PCBuildReadSerializer(page, many=True, context={"request": request})
        return paginator.get_paginated_response(serializer.data)

    def post(self, request, *args, **kwargs):
        serializer = PCBuildWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        build = _save_build(serializer, user=request.user)
        return api_response(
            data=PCBuildReadSerializer(build, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class PCBuildDetailView(APIView):
    """Retrieve (GET), update (PATCH), or delete (DELETE) a single build."""

    permission_classes = [IsAuthenticated]

    def get_object(self, request, pk):
        build = get_object_or_404(_builds(), pk=pk)
        if build.user_id != request.user.id and not request.user.is_staff:
            raise PermissionDenied("Not the owner of this build.")
        return build

    def get(self, request, *args, **kwargs):
        build = self.get_object(request, kwargs["pk"])
        return api_response(
            data=PCBuildReadSerializer(build, context={"request": request}).data,
        )

    def patch(self, request, *args, **kwargs):
        serializer = PCBuildWriteSerializer(
            self.get_object(request, kwargs["pk"]), data=request.data, partial=True,
        )
        serializer.is_valid(raise_exception=True)
        build = _save_build(serializer)
        return api_response(
            data=PCBuildReadSerializer(build, context={"request": request}).data,
        )

    def delete(self, request, *args, **kwargs):
        build = self.get_object(request, kwargs["pk"])
        pk = build.pk
        build.delete()
        return api_response(data={"id": pk}, message="Build deleted.")


class SharedPCBuildView(APIView):
    """``GET /builds/share/<token>/`` -- public when ``is_public=True``.

    Owners and staff can always view a build, whatever the public flag.
    """

    permission_classes = [AllowAny]

    def get(self, request, *args, **kwargs):
        build = get_object_or_404(_builds(), share_token=kwargs["token"])
        user = request.user
        if not build.is_public and not (
            user.is_authenticated and (build.user_id == user.id or user.is_staff)
        ):
            raise PermissionDenied("Build is private.")
        return api_response(
            data=PCBuildReadSerializer(build, context={"request": request}).data,
        )
