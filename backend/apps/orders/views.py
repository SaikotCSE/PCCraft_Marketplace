"""Order views -- Module 4.

All endpoints listed in the spec are implemented here.  Views are
intentionally thin: every business rule lives in
``apps.orders.services``.  Views translate HTTP <-> service calls and
wrap results in the standard ``APIResponse`` envelope.

Endpoint summary (mounted by ``apps/orders/urls.py``):

    GET    /api/v1/addresses/                 -> AddressListCreateView
    POST   /api/v1/addresses/                 -> AddressListCreateView
    GET    /api/v1/addresses/{id}/            -> AddressDetailView
    PATCH  /api/v1/addresses/{id}/            -> AddressDetailView
    DELETE /api/v1/addresses/{id}/            -> AddressDetailView
    POST   /api/v1/addresses/{id}/set-default/ -> AddressSetDefaultView

    GET    /api/v1/orders/                    -> OrderListCreateView
    POST   /api/v1/orders/                    -> OrderListCreateView
    GET    /api/v1/orders/{order_number}/     -> OrderDetailView
    POST   /api/v1/orders/{order_number}/cancel/ -> OrderCancelView

    GET    /api/v1/vendor/orders/             -> VendorOrderListView
    GET    /api/v1/vendor/orders/{order_number}/ -> VendorOrderDetailView
    PATCH  /api/v1/vendor/orders/items/{id}/status/ -> VendorOrderItemStatusView

    POST   /api/v1/orders/items/{id}/return/        -> ReturnInitiateView
    GET    /api/v1/returns/                         -> CustomerReturnListView
    GET    /api/v1/returns/{id}/                    -> CustomerReturnDetailView
    POST   /api/v1/returns/{id}/ship-back/          -> CustomerShipBackView

    GET    /api/v1/vendor/returns/                  -> VendorReturnListView
    PATCH  /api/v1/vendor/returns/{id}/review/      -> VendorReturnReviewView
    PATCH  /api/v1/vendor/returns/{id}/mark-received/ -> VendorReturnMarkReceivedView

    GET    /api/v1/admin/returns/                   -> AdminReturnListView
    PATCH  /api/v1/admin/returns/{id}/process-refund/  -> AdminReturnProcessRefundView
    PATCH  /api/v1/admin/returns/{id}/confirm-refund/  -> AdminReturnConfirmRefundView
"""
from __future__ import annotations

import logging

from django.core.exceptions import ValidationError
from django.db.models import Q
from rest_framework import status as drf_status
from rest_framework.exceptions import NotFound
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.common.pagination import StandardResultsPagination
from apps.common.permissions import IsAdmin, IsApprovedVendor, IsCustomer
from apps.common.request import query_date, query_int, query_text
from apps.common.response import APIResponse, api_response
from apps.orders.models import (
    Order,
    OrderItem,
    OrderItemStatus,
    OrderStatus,
    ReturnRequest,
    ReturnStatus,
    ShippingAddress,
)
from apps.orders.serializers import (
    AdminReturnActionSerializer,
    CustomerShipBackSerializer,
    OrderCreateSerializer,
    OrderItemSerializer,
    OrderItemStatusUpdateSerializer,
    OrderPaySerializer,
    OrderSerializer,
    ReturnRequestCreateSerializer,
    ReturnRequestSerializer,
    ShippingAddressSerializer,
    VendorReturnReceivedSerializer,
    VendorReturnReviewSerializer,
)
from apps.orders.services import (
    MAX_RETURN_EVIDENCE,
    ORDER_PREFETCH,
    AddressService,
    OrderAdminService,
    OrderAdminServiceError,
    OrderService,
    ReturnAdminService,
    ReturnService,
)

logger = logging.getLogger(__name__)


def _bad_request(
    code: str,
    message: str,
    fields: dict | None = None,
    *,
    status: int = drf_status.HTTP_400_BAD_REQUEST,
) -> APIResponse:
    """Return a typed-error envelope.

    ``status`` defaults to 400 for validation errors but callers may pass
    404 (resource missing) or 409 (conflict) etc. -- keeping the
    overload option visible at the call site keeps the helper generic.
    """
    error = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    return api_response(status=status, error=error)


def _service_error(exc: ValidationError):
    """Translate a ``ValidationError`` raised in services into our envelope."""
    return _bad_request("validation_error", "; ".join(exc.messages))


def _order_response(request, order_id, status: int = drf_status.HTTP_200_OK):
    """Re-read an order with everything the serializer needs."""
    order = Order.objects.prefetch_related(*ORDER_PREFETCH).get(pk=order_id)
    return api_response(
        data=OrderSerializer(order, context={"request": request}).data, status=status,
    )


def _query_choice(request, name: str, choices) -> str:
    """Read a query parameter that must be one of a ``TextChoices``."""
    value = (request.query_params.get(name) or "").strip()
    if value and value not in choices.values:
        raise DRFValidationError(
            {name: ["Must be one of: %s." % ", ".join(choices.values)]}
        )
    return value


def _narrow(request, qs, search_fields: tuple[str, ...]):
    """Apply the filters the order and return tables share.

    ``search`` (any of ``search_fields``), ``date_from`` / ``date_to`` (both
    inclusive) and ``ordering=created_at`` for oldest first.
    """
    term = query_text(request, "search")
    if term:
        match = Q()
        for field in search_fields:
            match |= Q(**{f"{field}__icontains": term})
        qs = qs.filter(match)
    date_from = query_date(request, "date_from")
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    date_to = query_date(request, "date_to")
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    if request.query_params.get("ordering") == "created_at":
        return qs.order_by("created_at", "pk")
    return qs.order_by("-created_at", "-pk")


RETURN_SEARCH_FIELDS = (
    "return_number",
    "order_item__order__order_number",
    "order_item__product_name_snapshot",
    "customer__full_name",
)


# ===========================================================================
# Address endpoints
# ===========================================================================
class AddressListCreateView(APIView):
    """``GET / POST /api/v1/addresses/``."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def get(self, request, *args, **kwargs):
        rows = AddressService.list_for_user(request.user)
        data = ShippingAddressSerializer(rows, many=True).data
        return api_response(data=data, status=drf_status.HTTP_200_OK)

    def post(self, request, *args, **kwargs):
        serializer = ShippingAddressSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )
        try:
            address = AddressService.create_address(request.user, serializer.validated_data)
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data=ShippingAddressSerializer(address).data,
            status=drf_status.HTTP_201_CREATED,
        )


class AddressDetailView(APIView):
    """``GET/PATCH/DELETE /api/v1/addresses/{id}/``."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def _get_address(self, request, address_id) -> ShippingAddress:
        try:
            return ShippingAddress.objects.get(pk=address_id, user=request.user)
        except ShippingAddress.DoesNotExist as exc:
            raise NotFound("Address not found.") from exc

    def get(self, request, address_id, *args, **kwargs):
        address = self._get_address(request, address_id)
        return api_response(
            data=ShippingAddressSerializer(address).data,
            status=drf_status.HTTP_200_OK,
        )

    def patch(self, request, address_id, *args, **kwargs):
        address = self._get_address(request, address_id)
        serializer = ShippingAddressSerializer(address, data=request.data, partial=True)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )
        try:
            address = AddressService.update_address(address, serializer.validated_data)
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data=ShippingAddressSerializer(address).data,
            status=drf_status.HTTP_200_OK,
        )

    def delete(self, request, address_id, *args, **kwargs):
        address = self._get_address(request, address_id)
        try:
            AddressService.delete_address(address)
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data={"message": "Address deleted.", "id": str(address_id)},
            status=drf_status.HTTP_200_OK,
        )


class AddressSetDefaultView(APIView):
    """``POST /api/v1/addresses/{id}/set-default/``."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def post(self, request, address_id, *args, **kwargs):
        try:
            address = AddressService.set_default(request.user, address_id)
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data=ShippingAddressSerializer(address).data,
            status=drf_status.HTTP_200_OK,
        )


# ===========================================================================
# Order endpoints (customer-facing)
# ===========================================================================
class OrderListCreateView(APIView):
    """``GET/POST /api/v1/orders/`` -- single endpoint for customer orders.

    * ``GET``  -> paginated order history (status / date_from / date_to filters,
      ``ordering=created_at`` for oldest first)
    * ``POST`` -> place an order from the current cart
    """

    permission_classes = (IsAuthenticated, IsCustomer)

    def get(self, request, *args, **kwargs):
        qs = (
            Order.objects
            .filter(user=request.user)
            .prefetch_related(*ORDER_PREFETCH)
        )
        status_filter = _query_choice(request, "status", OrderStatus)
        if status_filter:
            qs = qs.filter(status=status_filter)
        qs = _narrow(request, qs, ("order_number",))

        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(
            OrderSerializer(page, many=True, context={"request": request}).data
        )

    def post(self, request, *args, **kwargs):
        serializer = OrderCreateSerializer(
            data=request.data, context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        try:
            order = OrderService.create_order_from_cart(
                user=request.user,
                address_id=serializer.validated_data["address_id"].pk,
                notes=serializer.validated_data["notes"],
                payment_method=serializer.validated_data["payment_method"],
            )
        except ValidationError as exc:
            return _service_error(exc)
        return _order_response(request, order.pk, drf_status.HTTP_201_CREATED)


class OrderDetailView(APIView):
    """``GET /api/v1/orders/{order_number}/`` -- one order."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def get(self, request, order_number, *args, **kwargs):
        order_id = (
            Order.objects
            .filter(order_number=order_number, user=request.user)
            .values_list("pk", flat=True)
            .first()
        )
        if order_id is None:
            raise NotFound("Order not found.")
        return _order_response(request, order_id)


class OrderCancelView(APIView):
    """``POST /api/v1/orders/{order_number}/cancel/``."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def post(self, request, order_number, *args, **kwargs):
        try:
            order = Order.objects.get(order_number=order_number, user=request.user)
        except Order.DoesNotExist as exc:
            raise NotFound("Order not found.") from exc
        try:
            OrderService.cancel_order(order.pk, request.user)
        except ValidationError as exc:
            return _service_error(exc)
        return _order_response(request, order.pk)


class OrderMarkPaidView(APIView):
    """``POST /api/v1/orders/{order_number}/mark-paid/`` -- staff only.

    Records an online payment by hand, for example after an outage. Buyers
    use :class:`OrderPayView`; vendors record cash on delivery through
    :class:`VendorCodCollectView`.
    """

    permission_classes = (IsAuthenticated, IsAdmin)

    def post(self, request, order_number, *args, **kwargs):
        try:
            order = Order.objects.get(order_number=order_number)
        except Order.DoesNotExist as exc:
            raise NotFound("Order not found.") from exc
        try:
            OrderService.mark_paid(order.pk, request.user)
        except ValidationError as exc:
            return _service_error(exc)
        return _order_response(request, order.pk)


class OrderPayView(APIView):
    """``POST /api/v1/orders/{order_number}/pay/``.

    Simulated online-gateway payment.  Body:

    ::

        { "trx_id": "<customer-provided transaction id>",
          "gateway_ref": "<optional, mostly for tests>" }

    Restricted to non-COD orders; the vendor records cash on delivery.
    """

    permission_classes = (IsAuthenticated, IsCustomer)

    def post(self, request, order_number, *args, **kwargs):
        try:
            order = Order.objects.get(order_number=order_number, user=request.user)
        except Order.DoesNotExist as exc:
            raise NotFound("Order not found.") from exc
        serializer = OrderPaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            OrderService.pay_online(order.pk, request.user, **serializer.validated_data)
        except ValidationError as exc:
            return _service_error(exc)
        return _order_response(request, order.pk)


# ===========================================================================
# Vendor order endpoints
# ===========================================================================
class VendorOrderListView(APIView):
    """``GET /api/v1/vendor/orders/`` -- order items for this vendor.

    Optional filters: ``status`` (item status), ``order_status`` (parent
    order status), ``search``, ``date_from`` / ``date_to``, ``ordering``.
    """

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def get(self, request, *args, **kwargs):
        vendor_profile = getattr(request.user, "vendor_profile", None)
        if vendor_profile is None:
            return api_response(
                status=drf_status.HTTP_403_FORBIDDEN,
                error={"code": "permission_denied", "message": "Vendor profile missing."},
            )

        qs = OrderService.list_for_vendor(vendor_profile)
        status_filter = _query_choice(request, "status", OrderItemStatus)
        if status_filter:
            qs = qs.filter(item_status=status_filter)
        order_status = _query_choice(request, "order_status", OrderStatus)
        if order_status:
            qs = qs.filter(order__status=order_status)
        qs = _narrow(request, qs, (
            "order__order_number", "product_name_snapshot", "order__user__full_name",
        ))

        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        rows = OrderItemSerializer(page, many=True, context={"request": request}).data
        # Each row carries the parts of its order that the vendor's table shows.
        for row, item in zip(rows, page, strict=True):
            order = item.order
            full_name = (order.user.full_name or "").strip()
            row.update({
                "order_number": order.order_number,
                "order_status": order.status,
                "product_name": row["product_name_snapshot"],
                "customer_name": full_name,
                "customer_first_name": full_name.split(" ")[0],
                "order_date": order.created_at.isoformat(),
                # Lets the vendor see whether cash is due at the door.
                "payment_method": order.payment_method,
                "payment_status": order.payment_status,
                "paid_at": order.paid_at.isoformat() if order.paid_at else None,
            })
        return paginator.get_paginated_response(rows)


class VendorOrderDetailView(APIView):
    """``GET /api/v1/vendor/orders/{order_number}/`` -- one order's vendor view."""

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def get(self, request, order_number, *args, **kwargs):
        vendor_profile = getattr(request.user, "vendor_profile", None)
        if vendor_profile is None:
            return api_response(
                status=drf_status.HTTP_403_FORBIDDEN,
                error={"code": "permission_denied", "message": "Vendor profile missing."},
            )

        try:
            order = (
                Order.objects
                .prefetch_related(*ORDER_PREFETCH)
                .get(order_number=order_number)
            )
        except Order.DoesNotExist as exc:
            raise NotFound("Order not found.") from exc

        items = [
            it for it in order.items.all() if it.vendor_id == vendor_profile.pk
        ]
        if not items:
            raise NotFound("No items in this order belong to your store.")

        # Only this vendor's share: the rest is another store's business.
        subtotal = sum(
            it.line_total for it in items if it.item_status != OrderItemStatus.CANCELLED
        )
        data = {
            "id": str(order.pk),
            "order_number": order.order_number,
            "status": order.status,
            "payment_method": order.payment_method,
            "payment_status": order.payment_status,
            "vendor_subtotal": str(subtotal),
            "notes": order.notes,
            "shipping_address": order.shipping_address_snapshot,
            "items": OrderItemSerializer(
                items, many=True, context={"request": request},
            ).data,
            "created_at": order.created_at.isoformat() if order.created_at else None,
        }
        return api_response(data=data, status=drf_status.HTTP_200_OK)


class VendorOrderItemStatusView(APIView):
    """``PATCH /api/v1/vendor/orders/items/{id}/status/``."""

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def patch(self, request, item_id, *args, **kwargs):
        vendor_profile = getattr(request.user, "vendor_profile", None)
        if vendor_profile is None:
            return api_response(
                status=drf_status.HTTP_403_FORBIDDEN,
                error={"code": "permission_denied", "message": "Vendor profile missing."},
            )

        serializer = OrderItemStatusUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )

        try:
            item = OrderService.update_item_status(
                item_id=item_id,
                vendor_profile=vendor_profile,
                new_status=serializer.validated_data["status"],
                tracking_number=serializer.validated_data.get("tracking_number", ""),
            )
        except ValidationError as exc:
            return _service_error(exc)

        return api_response(
            data={
                **OrderItemSerializer(item, context={"request": request}).data,
                "order_number": item.order.order_number,
                "order_status": item.order.status,
                "payment_status": item.order.payment_status,
            },
            status=drf_status.HTTP_200_OK,
        )


class VendorCodCollectView(APIView):
    """``POST /api/v1/vendor/orders/items/{id}/cod-collect/``.

    The vendor records that the courier collected the cash for a delivered
    COD order. Doing it twice changes nothing.

    Answers with the payment fields only: the rest of the order may belong
    to other vendors.
    """

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def post(self, request, item_id, *args, **kwargs):
        vendor_profile = request.user.vendor_profile
        item = OrderItem.objects.filter(pk=item_id, vendor=vendor_profile).first()
        if item is None:
            raise NotFound("Order item not found.")
        try:
            order = OrderService.mark_cod_collected_by_vendor(
                item.order_id, vendor_profile,
            )
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(data={
            "id": str(item.pk),
            "order_number": order.order_number,
            "order_status": order.status,
            "payment_method": order.payment_method,
            "payment_status": order.payment_status,
            "paid_at": order.paid_at.isoformat() if order.paid_at else None,
        })


# ===========================================================================
# Module 5 -- Returns & Refunds endpoints
# ===========================================================================
class ReturnInitiateView(APIView):
    """``POST /api/v1/orders/items/{id}/return/`` -- customer starts a return.

    Accepts ``multipart/form-data`` so the customer can attach up to
    ``MAX_RETURN_EVIDENCE`` (4) photos in the same request.
    """

    permission_classes = (IsAuthenticated, IsCustomer)
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def post(self, request, item_id, *args, **kwargs):
        serializer = ReturnRequestCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )

        images = request.FILES.getlist("images")
        if len(images) > MAX_RETURN_EVIDENCE:
            return _bad_request(
                "too_many_images",
                "You can upload at most %d evidence images."
                % MAX_RETURN_EVIDENCE,
            )

        try:
            ret = ReturnService.initiate_return(
                user=request.user,
                order_item_id=item_id,
                reason=serializer.validated_data["reason"],
                description=serializer.validated_data["description"],
                images=images,
            )
        except ValidationError as exc:
            return _service_error(exc)

        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_201_CREATED,
        )


class CustomerReturnListView(APIView):
    """``GET /api/v1/returns/`` -- the customer's own returns."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def get(self, request, *args, **kwargs):
        qs = ReturnService.list_for_customer(request.user)
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        data = ReturnRequestSerializer(
            page if page is not None else qs,
            many=True, context={"request": request},
        ).data
        if page is not None:
            return paginator.get_paginated_response(data)
        return api_response(data=data, status=drf_status.HTTP_200_OK)


class CustomerReturnDetailView(APIView):
    """``GET /api/v1/returns/{id}/`` -- single return detail."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def get(self, request, return_id, *args, **kwargs):
        try:
            ret = ReturnRequest.objects.select_related(
                "order_item", "order_item__order", "order_item__vendor",
                "customer",
            ).prefetch_related("evidence").get(
                pk=return_id, customer=request.user,
            )
        except ReturnRequest.DoesNotExist as exc:
            raise NotFound("Return request not found.") from exc
        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )


class CustomerShipBackView(APIView):
    """``POST /api/v1/returns/{id}/ship-back/`` -- customer sends it back."""

    permission_classes = (IsAuthenticated, IsCustomer)

    def post(self, request, return_id, *args, **kwargs):
        serializer = CustomerShipBackSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )
        try:
            ret = ReturnService.ship_back(
                user=request.user,
                return_id=return_id,
                tracking_number=serializer.validated_data["tracking_number"],
            )
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )


class VendorReturnListView(APIView):
    """``GET /api/v1/vendor/returns/`` -- returns for the vendor's items."""

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def get(self, request, *args, **kwargs):
        vendor_profile = getattr(request.user, "vendor_profile", None)
        if vendor_profile is None:
            return api_response(
                status=drf_status.HTTP_403_FORBIDDEN,
                error={"code": "permission_denied",
                       "message": "Vendor profile missing."},
            )

        qs = ReturnService.list_for_vendor(
            vendor_profile, status=_query_choice(request, "status", ReturnStatus),
        )
        qs = _narrow(request, qs, RETURN_SEARCH_FIELDS)
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        data = ReturnRequestSerializer(
            page if page is not None else qs,
            many=True, context={"request": request},
        ).data
        if page is not None:
            return paginator.get_paginated_response(data)
        return api_response(data=data, status=drf_status.HTTP_200_OK)


class VendorReturnReviewView(APIView):
    """``PATCH /api/v1/vendor/returns/{id}/review/`` -- approve / reject."""

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def patch(self, request, return_id, *args, **kwargs):
        vendor_profile = getattr(request.user, "vendor_profile", None)
        if vendor_profile is None:
            return api_response(
                status=drf_status.HTTP_403_FORBIDDEN,
                error={"code": "permission_denied",
                       "message": "Vendor profile missing."},
            )

        serializer = VendorReturnReviewSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )

        action = serializer.validated_data["action"]
        try:
            if action == "approve":
                ret = ReturnService.approve_return(
                    vendor_profile, return_id,
                    vendor_notes=serializer.validated_data.get("vendor_notes", ""),
                )
            else:  # reject
                ret = ReturnService.reject_return(
                    vendor_profile, return_id,
                    reason=serializer.validated_data.get("reason", ""),
                    vendor_notes=serializer.validated_data.get("vendor_notes", ""),
                )
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )


class VendorReturnMarkReceivedView(APIView):
    """``PATCH /api/v1/vendor/returns/{id}/mark-received/``."""

    permission_classes = (IsAuthenticated, IsApprovedVendor)

    def patch(self, request, return_id, *args, **kwargs):
        vendor_profile = getattr(request.user, "vendor_profile", None)
        if vendor_profile is None:
            return api_response(
                status=drf_status.HTTP_403_FORBIDDEN,
                error={"code": "permission_denied",
                       "message": "Vendor profile missing."},
            )

        serializer = VendorReturnReceivedSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )
        try:
            ret = ReturnService.mark_received(
                vendor_profile, return_id,
                vendor_notes=serializer.validated_data.get("vendor_notes", ""),
            )
        except ValidationError as exc:
            return _service_error(exc)
        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )


class AdminReturnListView(APIView):
    """``GET /api/v1/admin/returns/`` -- every return.

    Filters: ``status``, ``search``, ``date_from`` / ``date_to``, ``ordering``.
    """

    permission_classes = (IsAuthenticated, IsAdmin)

    def get(self, request, *args, **kwargs):
        qs = ReturnService.list_for_admin(
            status=_query_choice(request, "status", ReturnStatus),
        )
        qs = _narrow(
            request, qs, (*RETURN_SEARCH_FIELDS, "order_item__vendor__store_name"),
        )
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        data = ReturnRequestSerializer(
            page if page is not None else qs,
            many=True, context={"request": request},
        ).data
        if page is not None:
            return paginator.get_paginated_response(data)
        return api_response(data=data, status=drf_status.HTTP_200_OK)


class AdminReturnProcessRefundView(APIView):
    """``PATCH /api/v1/admin/returns/{id}/process-refund/``."""

    permission_classes = (IsAuthenticated, IsAdmin)

    def patch(self, request, return_id, *args, **kwargs):
        serializer = AdminReturnActionSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )
        try:
            ret = ReturnAdminService.process_refund(
                actor=request.user,
                return_id=return_id,
                admin_notes=serializer.validated_data.get("admin_notes", ""),
            )
        except OrderAdminServiceError as exc:
            return _bad_request(
                exc.code, exc.message, exc.fields or None, status=exc.http_status,
            )
        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )


class AdminReturnConfirmRefundView(APIView):
    """``PATCH /api/v1/admin/returns/{id}/confirm-refund/``."""

    permission_classes = (IsAuthenticated, IsAdmin)

    def patch(self, request, return_id, *args, **kwargs):
        serializer = AdminReturnActionSerializer(data=request.data)
        if not serializer.is_valid():
            return _bad_request(
                "validation_error",
                "One or more fields failed validation.",
                serializer.errors,
            )
        try:
            ret = ReturnAdminService.confirm_refund(
                actor=request.user,
                return_id=return_id,
                admin_notes=serializer.validated_data.get("admin_notes", ""),
            )
        except OrderAdminServiceError as exc:
            return _bad_request(
                exc.code, exc.message, exc.fields or None, status=exc.http_status,
            )
        return api_response(
            data=ReturnRequestSerializer(ret, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )


# ===========================================================================
# Module 9 -- Admin order endpoints (read-only list + detail)
# ===========================================================================
class AdminOrderListView(APIView):
    """``GET /api/v1/admin/orders/`` -- paginated order list with filters.

    Filters per spec: ``status``, ``date_from``, ``date_to``, ``vendor``
    (vendor profile id), ``search`` (order_number or customer email).
    """

    permission_classes = (IsAuthenticated, IsAdmin)

    def get(self, request, *args, **kwargs):
        qs = OrderAdminService.list_orders(
            status=_query_choice(request, "status", OrderStatus),
            date_from=query_date(request, "date_from"),
            date_to=query_date(request, "date_to"),
            vendor=query_int(request, "vendor"),
            search=query_text(request, "search"),
            ordering=request.query_params.get("ordering", "-created_at"),
        )
        paginator = StandardResultsPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(
            OrderSerializer(page, many=True, context={"request": request}).data
        )


class AdminOrderDetailView(APIView):
    """``GET /api/v1/admin/orders/{order_number}/`` -- full read-only detail."""

    permission_classes = (IsAuthenticated, IsAdmin)

    def get(self, request, order_number, *args, **kwargs):
        try:
            order = OrderAdminService.get_order_by_number(order_number)
        except OrderAdminServiceError as exc:
            # 404 (resource missing) must surface as 404, not 400.
            return _bad_request(
                exc.code, exc.message, exc.fields or None,
                status=exc.http_status,
            )
        return api_response(
            data=OrderSerializer(order, context={"request": request}).data,
            status=drf_status.HTTP_200_OK,
        )
