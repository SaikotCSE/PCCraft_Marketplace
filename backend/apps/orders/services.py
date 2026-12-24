"""Order business logic -- Module 4 (spec sec. "MODULE 4 -- Order System").

Two service classes:

* ``AddressService`` -- CRUD on ``ShippingAddress`` with the single-
  default-per-user invariant enforced in the model's ``save()``.
* ``OrderService``  -- order placement, cancel, vendor status updates.

Per CLAUDE.md rule #2 ("all views call services only -- no logic in
views") every business rule lives here; views are thin HTTP wrappers.

Stock handling notes:

* ``create_order_from_cart`` calls ``Product.objects.select_for_update``
  on every product before reading ``stock_quantity`` and again before
  decrementing, so two concurrent orders can't oversell a product.
* ``cancel_order`` adds the original quantity back; the same row lock
  is used.
"""
from __future__ import annotations

import datetime
import logging
import secrets
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Q
from django.db.models.functions import Greatest
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.cart.models import Cart
from apps.cart.services import CartService
from apps.common.audit import log_action
from apps.common.jobs import enqueue
from apps.common.validators import ImageValidator
from apps.orders.models import (
    CANCELLABLE_ORDER_STATUSES,
    RETURN_WINDOW_DAYS,
    Order,
    OrderItem,
    OrderItemStatus,
    OrderSequence,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    ReturnEvidence,
    ReturnReason,
    ReturnRequest,
    ReturnStatus,
    ShippingAddress,
)
from apps.products.models import Product

logger = logging.getLogger(__name__)

# Everything ``OrderSerializer`` reads, so a page of orders costs a fixed
# number of queries.
ORDER_PREFETCH = (
    "items", "items__vendor", "items__product", "items__return_request",
)


# ---------------------------------------------------------------------------
# AddressService
# ---------------------------------------------------------------------------
class AddressService:
    """Stateless facade for ``ShippingAddress`` mutations.

    The default-address invariant is enforced inside
    ``ShippingAddress.save()`` -- callers only need to flip the field
    and we handle the unsetting of siblings.
    """

    @staticmethod
    def list_for_user(user) -> list[ShippingAddress]:
        """Return all shipping addresses for ``user``.

        Default address first, then by most-recently-updated.

        Args:
            user: The :class:`CustomUser` whose address book to read.

        Returns:
            A list of :class:`ShippingAddress` instances ordered by
            ``-is_default`` and ``-updated_at``.
        """
        return list(
            ShippingAddress.objects
            .filter(user=user)
            .order_by("-is_default", "-updated_at")
        )

    @staticmethod
    @transaction.atomic
    def create_address(user, data: dict) -> ShippingAddress:
        """Insert a new address for ``user``.

        If the user has no existing address the new row is automatically
        marked ``is_default`` so the address book always has a default.
        """
        is_default = data.get("is_default")
        if is_default is None:
            # First address for this user -> auto-default.
            has_any = ShippingAddress.objects.filter(user=user).exists()
            is_default = not has_any

        # Normalise "BD"/"Bangladesh" -- spec default is "BD" but we
        # accept the longer name too.
        country = (data.get("country") or "Bangladesh").strip() or "Bangladesh"

        address = ShippingAddress(
            user=user,
            label=data.get("label", "Home"),
            full_name=data["full_name"],
            phone=data["phone"],
            street_address=data["street_address"],
            address_line2=data.get("address_line2", ""),
            city=data["city"],
            district=data["district"],
            postal_code=data.get("postal_code", ""),
            country=country,
            is_default=bool(is_default),
        )
        address.save()
        logger.info(
            "address.create user_id=%s address_id=%s default=%s",
            user.pk, address.pk, address.is_default,
        )
        return address

    @staticmethod
    @transaction.atomic
    def update_address(address: ShippingAddress, data: dict) -> ShippingAddress:
        """Patch an existing address.

        If ``is_default`` is set truthy, the model's ``save()`` will
        unset all sibling defaults for the same user.
        """
        for field in (
            "label", "full_name", "phone", "street_address",
            "address_line2", "city", "district", "postal_code", "country",
        ):
            if field in data:
                setattr(address, field, data[field] or "")
        if "is_default" in data:
            address.is_default = bool(data["is_default"])
        address.save()
        return address

    @staticmethod
    @transaction.atomic
    def delete_address(address: ShippingAddress) -> None:
        """Delete an address.

        Raises ``ValidationError`` if the address is the user's only
        default -- the caller must set another default first.
        """
        if address.is_default:
            others = ShippingAddress.objects.filter(
                user_id=address.user_id,
            ).exclude(pk=address.pk).exists()
            if not others:
                raise ValidationError(
                    "Cannot delete the only address. Add another address first."
                )
            # If there are other addresses, promote the most-recently-updated
            # one to default so the address book always has one.
            new_default = (
                ShippingAddress.objects
                .filter(user_id=address.user_id)
                .exclude(pk=address.pk)
                .order_by("-updated_at")
                .first()
            )
            if new_default:
                new_default.is_default = True
                new_default.save(update_fields=("is_default", "updated_at"))
        address.delete()

    @staticmethod
    @transaction.atomic
    def set_default(user, address_id) -> ShippingAddress:
        """Mark ``address_id`` as the user's default address."""
        try:
            address = ShippingAddress.objects.select_for_update().get(
                pk=address_id, user=user,
            )
        except ShippingAddress.DoesNotExist as exc:
            raise NotFound("Address not found.") from exc
        address.is_default = True
        address.save()  # save() unsets siblings
        return address


# -- Order totals ----------------------------------------------------
#
# Flat shipping fee (BDT 60) and 5% VAT applied to the post-discount
# subtotal. These rules are mirrored on the frontend cart store
# (``useCartStore.js``) so the Order Summary shown on the Checkout
# page matches the Price Summary that lands on the saved order.
FLAT_SHIPPING_FEE = Decimal("60.00")
VAT_RATE = Decimal("0.05")


# ---------------------------------------------------------------------------
# OrderService
# ---------------------------------------------------------------------------
class OrderService:
    """Stateless facade for order placement, cancellation, vendor updates."""

    # -- number generation ---------------------------------------------
    # Per spec: PCM-YYYYMMDD-NNNNN (5-digit zero-padded per-day sequence).
    @staticmethod
    def _today_prefix() -> str:
        return "PCM-" + timezone.localdate().strftime("%Y%m%d") + "-"

    @staticmethod
    @transaction.atomic
    def generate_order_number() -> str:
        """Return the next ``PCM-YYYYMMDD-NNNNN`` identifier.

        The day's counter row is locked until the caller's transaction ends,
        so concurrent checkouts queue up instead of reading the same number.
        """
        day = timezone.localdate()
        OrderSequence.objects.get_or_create(day=day)
        sequence = OrderSequence.objects.select_for_update().get(day=day)
        sequence.last_value += 1
        sequence.save(update_fields=["last_value"])
        return "%s%05d" % (OrderService._today_prefix(), sequence.last_value)

    # -- order placement ------------------------------------------------
    @staticmethod
    @transaction.atomic
    def create_order_from_cart(
        user,
        address_id: str,
        *,
        notes: str = "",
        payment_method: str = "COD",
    ) -> Order:
        """Convert the user's cart into a new Order.

        7-step atomic flow (per spec):

        1. Fetch cart, validate not empty, validate no unavailable items.
        2. Validate stock for each item (atomic, ``select_for_update``).
        3. Create ``Order`` with ``shipping_address_snapshot``.
        4. Create ``OrderItem`` per cart item (``unit_price`` =
           ``product.effective_price``).
        5. Decrement ``stock_quantity`` for each product (atomic).
        6. ``CartService.clear_cart(cart)``.
        7. Return created order.

        Every order starts as ``PENDING_PAYMENT``. A cash order moves on when
        the vendor accepts it; an online order moves to ``CONFIRMED`` when it
        is paid, and is cancelled by ``auto_cancel_stale_pending_payments``
        when it isn't.
        """
        # -- 1. cart & address fetch -----------------------------------
        cart = (
            Cart.objects
            .select_for_update()
            .filter(user=user)
            .first()
        )
        if cart is None:
            raise ValidationError("Your cart is empty.")
        items = list(
            cart.items.select_related("product", "product__vendor")
            .order_by("created_at")
        )
        if not items:
            raise ValidationError("Your cart is empty.")

        try:
            address = ShippingAddress.objects.get(pk=address_id, user=user)
        except ShippingAddress.DoesNotExist as exc:
            raise ValidationError("Shipping address not found.") from exc

        # -- 2. lock products & validate stock -------------------------
        # Locked in primary-key order, so two checkouts that share products
        # can't deadlock. The cart's ``is_unavailable`` flag is ignored: it
        # may be stale, and the locked rows are the truth.
        locked_products = {
            product.pk: product
            for product in (
                Product.objects
                .select_for_update(of=("self",))
                .select_related("vendor", "vendor__user")
                .prefetch_related("images")
                .filter(pk__in=[it.product_id for it in items])
                .order_by("pk")
            )
        }
        for it in items:
            product = locked_products.get(it.product_id)
            if product is None or not product.is_on_sale_to_public:
                raise ValidationError(
                    "Product '%s' is no longer available." % it.product.name
                )
            if product.stock_quantity < it.quantity:
                raise ValidationError(
                    "Insufficient stock for '%s' (requested %d, available %d)."
                    % (product.name, it.quantity, product.stock_quantity)
                )

        # -- 3. order header -------------------------------------------
        chosen_method = (payment_method or "").strip().upper() or PaymentMethod.COD
        if chosen_method not in PaymentMethod.values:
            raise ValidationError("Unsupported payment method '%s'." % chosen_method)
        order = Order.objects.create(
            user=user,
            order_number=OrderService.generate_order_number(),
            status=OrderStatus.PENDING_PAYMENT,
            payment_status=PaymentStatus.PENDING,
            payment_method=chosen_method,
            shipping_address_snapshot=address.to_snapshot(),
            notes=notes or "",
        )

        # -- 4. order items + 5. stock decrement -----------------------
        subtotal = Decimal("0.00")
        for it in items:
            product = locked_products[it.product_id]
            effective = product.effective_price
            base = product.base_price
            discount = max(Decimal("0.00"), base - effective)

            image = product.primary_image_file
            OrderItem.objects.create(
                order=order,
                product=product,
                vendor=product.vendor,
                product_name_snapshot=product.name,
                product_slug_snapshot=product.slug,
                primary_image_url=image.name if image else "",
                unit_price=effective,
                discount_snapshot=discount * it.quantity,
                quantity=it.quantity,
                item_status=OrderItemStatus.CONFIRMED,
            )
            subtotal += effective * it.quantity

            Product.objects.filter(pk=product.pk).update(
                stock_quantity=F("stock_quantity") - it.quantity,
                total_sold=F("total_sold") + it.quantity,
            )

        OrderService._set_totals(order, subtotal)

        # -- 6. clear cart ---------------------------------------------
        CartService.clear_cart(cart)

        logger.info(
            "order.create ok order_id=%s order_number=%s items=%d total=%s",
            order.pk, order.order_number, len(items), order.total,
        )

        from apps.orders.tasks import notify_order_placed
        enqueue(notify_order_placed, str(order.pk))

        # -- 7. return -------------------------------------------------
        return order

    # -- shared helpers ------------------------------------------------
    @staticmethod
    def _lock_order(order_id) -> Order:
        """Lock and return the order. Every change to an order starts here."""
        order = Order.objects.select_for_update().filter(pk=order_id).first()
        if order is None:
            raise NotFound("Order not found.")
        return order

    @staticmethod
    def _restock(item: OrderItem) -> None:
        """Put one line's units back on sale."""
        if item.product_id is None:
            return
        Product.all_objects.filter(pk=item.product_id).update(
            stock_quantity=F("stock_quantity") + item.quantity,
            total_sold=Greatest(F("total_sold") - item.quantity, 0),
        )

    @staticmethod
    def _sync_order_status(order: Order) -> None:
        """Derive the order's status from its lines and save it.

        An order can hold lines from several vendors, so it only counts as
        shipped or delivered once every line that wasn't cancelled is.
        """
        items = list(order.items.all())
        open_items = [i for i in items if i.item_status != OrderItemStatus.CANCELLED]
        statuses = {i.item_status for i in open_items}
        now = timezone.now()

        if not open_items:
            new_status = OrderStatus.CANCELLED
        elif statuses == {OrderItemStatus.DELIVERED}:
            new_status = OrderStatus.DELIVERED
            returns = set(
                ReturnRequest.objects
                .filter(order_item__in=open_items)
                .exclude(status=ReturnStatus.REJECTED)
                .values_list("status", "order_item_id")
            )
            if any(state != ReturnStatus.REFUNDED for state, _ in returns):
                new_status = OrderStatus.RETURN_REQUESTED
            elif len(returns) == len(open_items):
                new_status = OrderStatus.RETURNED
        elif statuses <= {OrderItemStatus.SHIPPED, OrderItemStatus.DELIVERED}:
            new_status = OrderStatus.SHIPPED
        elif statuses != {OrderItemStatus.CONFIRMED}:
            new_status = OrderStatus.PROCESSING
        else:
            # No vendor has started yet; payment decides between the two.
            new_status = order.status

        order.status = new_status
        progressed = new_status not in {OrderStatus.PENDING_PAYMENT, OrderStatus.CANCELLED}
        if progressed and order.confirmed_at is None:
            order.confirmed_at = now
        if new_status == OrderStatus.CANCELLED and order.cancelled_at is None:
            order.cancelled_at = now
        shipped = [i.shipped_at for i in open_items if i.shipped_at]
        if open_items and len(shipped) == len(open_items) and order.shipped_at is None:
            order.shipped_at = max(shipped)
        delivered = [i.delivered_at for i in open_items if i.delivered_at]
        if open_items and len(delivered) == len(open_items) and order.delivered_at is None:
            order.delivered_at = max(delivered)
        order.save(update_fields=(
            "status", "confirmed_at", "cancelled_at", "shipped_at", "delivered_at", "updated_at",
        ))

    @staticmethod
    def _queue_refund_if_paid(order: Order) -> None:
        """Refund a fully cancelled order, if money was taken for it."""
        if order.payment_status == PaymentStatus.PAID:
            from apps.orders.tasks import process_refund_after_cancel
            enqueue(process_refund_after_cancel, str(order.pk))

    @staticmethod
    def record_refund(order: Order, amount: Decimal, reference: str) -> None:
        """Record money sent back to the buyer of a locked, paid order.

        Simulated, like ``pay_online``: a real gateway call belongs here. The
        payment turns REFUNDED once the buyer keeps nothing from the order; a
        partial refund leaves it PAID.
        """
        order.refunded_amount += amount
        order.refunded_at = timezone.now()
        order.refund_reference = reference[:64]
        if order.status in {OrderStatus.CANCELLED, OrderStatus.RETURNED}:
            order.payment_status = PaymentStatus.REFUNDED
        order.save(update_fields=(
            "refunded_amount", "refunded_at", "refund_reference",
            "payment_status", "updated_at",
        ))

    @staticmethod
    def _set_totals(order: Order, subtotal: Decimal) -> None:
        """Price the order. ``useCartStore.js`` mirrors these rules."""
        order.subtotal = subtotal
        order.shipping_fee = FLAT_SHIPPING_FEE
        order.tax = (subtotal * VAT_RATE).quantize(Decimal("0.01"))
        order.total = subtotal + order.shipping_fee + order.tax - order.discount
        order.save(update_fields=("subtotal", "shipping_fee", "tax", "total", "updated_at"))

    @staticmethod
    def _settle_cancelled_line(order: Order, item: OrderItem) -> None:
        """Put the money right after a vendor cancelled one line."""
        if order.status == OrderStatus.CANCELLED:
            OrderService._queue_refund_if_paid(order)
        elif order.payment_status == PaymentStatus.PAID:
            OrderService.record_refund(
                order, item.refundable_amount, "RFN-" + secrets.token_hex(4).upper(),
            )
        else:
            # Not paid yet: the buyer simply owes less.
            remaining = order.items.exclude(item_status=OrderItemStatus.CANCELLED)
            OrderService._set_totals(order, sum(i.line_total for i in remaining))

    # -- cancel --------------------------------------------------------
    @staticmethod
    @transaction.atomic
    def cancel_order(order_id, user) -> Order:
        """Cancel a whole order, restore its stock and refund it if paid.

        Allowed for the buyer or staff, and only until a vendor starts working
        on it (see ``CANCELLABLE_ORDER_STATUSES``).
        """
        order = OrderService._lock_order(order_id)
        if order.user_id != user.pk and not (user.is_staff or user.is_superuser):
            raise ValidationError("You cannot cancel this order.")
        if order.status not in CANCELLABLE_ORDER_STATUSES:
            raise ValidationError(
                "Order cannot be cancelled in status '%s'." % order.status
            )
        # Lines a vendor already cancelled have had their stock restored.
        for item in order.items.exclude(item_status=OrderItemStatus.CANCELLED):
            OrderService._restock(item)
            item.item_status = OrderItemStatus.CANCELLED
            item.save(update_fields=("item_status", "updated_at"))
        OrderService._sync_order_status(order)
        OrderService._queue_refund_if_paid(order)
        logger.info(
            "order.cancel ok order_id=%s order_number=%s",
            order.pk, order.order_number,
        )
        return order

    # -- vendor item-status update ------------------------------------
    # Forward-only progression: CONFIRMED -> PROCESSING -> SHIPPED -> DELIVERED.
    _ITEM_STATUS_FLOW = {
        OrderItemStatus.CONFIRMED: {OrderItemStatus.PROCESSING, OrderItemStatus.CANCELLED},
        OrderItemStatus.PROCESSING: {OrderItemStatus.SHIPPED},
        OrderItemStatus.SHIPPED: {OrderItemStatus.DELIVERED},
        OrderItemStatus.DELIVERED: set(),
        OrderItemStatus.CANCELLED: set(),
    }

    # -- mark paid (online defensively) --------------------------------
    @staticmethod
    @transaction.atomic
    def mark_paid(order_id, user) -> Order:
        """Staff-only: record an online payment by hand, e.g. after an outage.

        Buyers pay through ``pay_online``; cash is recorded by the vendor
        through ``mark_cod_collected_by_vendor``.
        """
        if not (user.is_staff or user.is_superuser):
            raise ValidationError("Only staff can record a payment by hand.")
        order = OrderService._lock_order(order_id)
        if order.payment_method == PaymentMethod.COD:
            raise ValidationError(
                "Cash on delivery is recorded by the vendor when it is collected."
            )
        if order.payment_status == PaymentStatus.PAID:
            return order
        OrderService._capture_payment(order)
        logger.info(
            "order.mark_paid ok order_id=%s order_number=%s user_id=%s",
            order.pk, order.order_number, user.pk,
        )
        return order

    @staticmethod
    @transaction.atomic
    def pay_online(
        order_id,
        user,
        trx_id: str,
        gateway_ref: str = "",
    ) -> Order:
        """Simulated bKash / Nagad / card payment by the buyer.

        There is no gateway behind this: the transaction id is recorded as
        given. A real integration must verify it with the provider here.
        """
        trx_id = (trx_id or "").strip()
        gateway_ref = (gateway_ref or "").strip()
        if not trx_id:
            raise ValidationError(
                "A transaction id is required to record an online payment."
            )
        order = OrderService._lock_order(order_id)
        if order.user_id != user.pk:
            raise ValidationError("You cannot update this order.")
        if order.payment_method == PaymentMethod.COD:
            raise ValidationError("Cash on delivery orders are paid to the courier.")
        if order.payment_status == PaymentStatus.PAID:
            # Idempotent re-submit (e.g. modal double-click).
            return order
        order.payment_trx_id = trx_id[:64]
        order.payment_gateway_ref = gateway_ref[:128]
        OrderService._capture_payment(order)
        logger.info(
            "order.pay_online ok order_id=%s order_number=%s method=%s user_id=%s",
            order.pk, order.order_number, order.payment_method, user.pk,
        )
        return order

    @staticmethod
    @transaction.atomic
    def mark_cod_collected_by_vendor(order_id, vendor_profile) -> Order:
        """Vendor records that the courier collected the cash.

        The order must be fully delivered, and the vendor must have delivered
        at least one of its lines.
        """
        order = OrderService._lock_order(order_id)
        if order.payment_method != PaymentMethod.COD:
            raise ValidationError(
                "Only COD orders can be 'collected' on the vendor side."
            )
        if not order.items.filter(
            vendor=vendor_profile, item_status=OrderItemStatus.DELIVERED,
        ).exists():
            raise ValidationError("You haven't delivered any items on this order.")
        if order.payment_status == PaymentStatus.PAID:
            return order
        if order.delivered_at is None:
            raise ValidationError(
                "COD can only be marked collected once the whole order is "
                "delivered. Current status: '%s'." % order.status
            )
        OrderService._capture_payment(order)
        logger.info(
            "order.cod_collected ok order_id=%s order_number=%s vendor_id=%s",
            order.pk, order.order_number, vendor_profile.pk,
        )
        return order

    @staticmethod
    def _capture_payment(order: Order) -> None:
        """Move a locked order to PAID; the three pay actions share this."""
        if order.payment_status not in {PaymentStatus.PENDING, PaymentStatus.FAILED}:
            raise ValidationError(
                "Payment cannot move from '%s' to 'PAID'." % order.payment_status
            )
        if order.status in {OrderStatus.CANCELLED, OrderStatus.RETURNED}:
            raise ValidationError("This order is closed and can't be paid.")
        now = timezone.now()
        order.payment_status = PaymentStatus.PAID
        order.paid_at = now
        if order.status == OrderStatus.PENDING_PAYMENT:
            order.status = OrderStatus.CONFIRMED
            order.confirmed_at = now
        order.save(update_fields=(
            "payment_status", "paid_at", "payment_trx_id", "payment_gateway_ref",
            "status", "confirmed_at", "updated_at",
        ))

    @staticmethod
    @transaction.atomic
    def update_item_status(
        item_id,
        vendor_profile,
        new_status: str,
        tracking_number: str = "",
    ) -> OrderItem:
        """Move one line forward, or cancel it before work has started.

        Cancelling restores the line's stock and, once nothing is left on the
        order, cancels and refunds the order itself.
        """
        order_id = (
            OrderItem.objects
            .filter(pk=item_id, vendor=vendor_profile)
            .values_list("order_id", flat=True)
            .first()
        )
        if order_id is None:
            raise NotFound("Order item not found in your store.")
        # The order first, then its line: the same lock order as cancel_order.
        order = OrderService._lock_order(order_id)
        item = OrderItem.objects.select_for_update().get(pk=item_id)
        item.order = order

        current = item.item_status
        if new_status not in OrderService._ITEM_STATUS_FLOW.get(current, set()):
            raise ValidationError(
                "Invalid transition: %s -> %s is not allowed."
                % (current, new_status)
            )
        awaiting_payment = (
            order.payment_method != PaymentMethod.COD
            and order.payment_status != PaymentStatus.PAID
        )
        if awaiting_payment and new_status == OrderItemStatus.PROCESSING:
            raise ValidationError(
                "This order is still waiting for the customer's online payment."
            )

        now = timezone.now()
        item.item_status = new_status
        if new_status == OrderItemStatus.SHIPPED:
            item.shipped_at = now
            item.tracking_number = (tracking_number or "").strip()
            if item.tracking_number:
                order.tracking_number = item.tracking_number
                order.save(update_fields=("tracking_number", "updated_at"))
        elif new_status == OrderItemStatus.DELIVERED:
            item.delivered_at = now
        item.save(update_fields=(
            "item_status", "shipped_at", "delivered_at", "tracking_number", "updated_at",
        ))
        if new_status == OrderItemStatus.CANCELLED:
            OrderService._restock(item)

        OrderService._sync_order_status(order)
        if new_status == OrderItemStatus.CANCELLED:
            OrderService._settle_cancelled_line(order, item)
        logger.info(
            "order.update_item_status ok item_id=%s new=%s order_status=%s",
            item.pk, new_status, order.status,
        )
        return item

    # -- vendor query helpers ------------------------------------------
    @staticmethod
    def list_for_vendor(vendor_profile):
        """Return ``OrderItem`` rows for a vendor, newest first."""
        return (
            OrderItem.objects
            .filter(vendor=vendor_profile)
            .select_related("order", "order__user", "product", "vendor", "return_request")
            .order_by("-created_at")
        )


# ===========================================================================
# ReturnService -- Module 5 (Returns & Refunds)
# ===========================================================================
# Spec §5 limits a customer to 4 evidence images per request.
MAX_RETURN_EVIDENCE = 4


class ReturnService:
    """Stateless facade for the 7-step return lifecycle.

    All state transitions live here; views only translate HTTP <-> service
    calls. The forward-only flow::

        PENDING -> APPROVED -> SHIPPED_BACK -> RECEIVED
                -> REFUND_INITIATED -> REFUNDED
        (PENDING | APPROVED) -> REJECTED   (terminal, except REJECTED)

    Each transition validates:

    * the caller is the right actor (customer / vendor / admin), and
    * the current status allows the transition (no skipping, no reverting).
    """

    # -- number generation ---------------------------------------------
    @staticmethod
    def _today_prefix() -> str:
        return "RET-" + timezone.localdate().strftime("%Y%m%d") + "-"

    @staticmethod
    def generate_return_number() -> str:
        """Return the next ``RET-YYYYMMDD-NNNNN`` identifier.

        Concurrency strategy: take an advisory row-level lock on the
        ``ReturnSequence`` table (one row, never deleted).  This sidesteps
        the ``FOR UPDATE cannot be applied to the nullable side of an
        outer join`` restriction that Django raises on queryset-level
        ``select_for_update`` when the queryset contains joins to other
        tables.
        """
        prefix = ReturnService._today_prefix()

        # Atomically bump a sequence row so the next number is unique.
        from apps.orders.models import ReturnSequence  # local to avoid cycle
        with transaction.atomic():
            (
                ReturnSequence.objects
                .select_for_update()
                .get_or_create(pk=1, defaults={"last_value": 0})
            )
            seq_row = (
                ReturnSequence.objects.select_for_update().get(pk=1)
            )
            seq_row.last_value += 1
            seq_row.save(update_fields=["last_value", "updated_at"])
            return "%s%05d" % (prefix, seq_row.last_value)

    # -- helpers --------------------------------------------------------
    @staticmethod
    def _lock_return(return_id, **scope) -> ReturnRequest:
        """Lock and return a return request, limited to ``scope``.

        ``scope`` keeps each caller to their own rows, e.g. ``customer=user``.
        The order is locked first so refunds and vendor updates can't overlap.
        """
        order_id = (
            ReturnRequest.objects
            .filter(pk=return_id, **scope)
            .values_list("order_item__order_id", flat=True)
            .first()
        )
        if order_id is None:
            raise NotFound("Return request not found.")
        order = OrderService._lock_order(order_id)
        ret = (
            ReturnRequest.objects
            .select_for_update(of=("self",))
            .select_related("order_item", "order_item__vendor", "customer")
            .prefetch_related("evidence")
            .get(pk=return_id)
        )
        ret.order_item.order = order
        return ret

    # -- 1. initiate (customer) ----------------------------------------
    @staticmethod
    @transaction.atomic
    def initiate_return(
        user,
        order_item_id,
        *,
        reason: str,
        description: str,
        images=None,
    ) -> ReturnRequest:
        """Customer opens a return request against an item they bought.

        Per spec §5:

        1. ``order_item.item_status == 'DELIVERED'``
        2. ``now - delivered_at <= 7 days`` (else the window closed)
        3. No existing ``ReturnRequest`` for this item
        4. Up to 4 evidence images stored under ``returns/evidence/``
        """
        # -- 1. fetch + lock the item row -------------------------------
        # NB: ``of=("self",)`` so the FOR UPDATE only locks the
        # ``orders_orderitem`` row and not the joined ``Order`` /
        # ``Product`` / ``VendorProfile`` tables.  Without this Django
        # raises ``FOR UPDATE cannot be applied to the nullable side of
        # an outer join`` because ``OrderItem.product`` is nullable
        # (ON DELETE SET NULL).
        order_id = (
            OrderItem.objects
            .filter(pk=order_item_id, order__user=user)
            .values_list("order_id", flat=True)
            .first()
        )
        if order_id is None:
            raise NotFound("Order item not found.")
        order = OrderService._lock_order(order_id)
        item = (
            OrderItem.objects
            .select_for_update(of=("self",))
            .select_related("vendor", "product")
            .get(pk=order_item_id)
        )
        item.order = order
        if item.item_status != OrderItemStatus.DELIVERED:
            raise ValidationError(
                "Only delivered items can be returned (current status: %s)."
                % item.item_status
            )

        # -- 2. window check -------------------------------------------
        delivered_at = item.delivered_at or item.order.delivered_at
        if delivered_at is None:
            raise ValidationError(
                "Delivery timestamp is missing -- cannot start a return."
            )
        age = timezone.now() - delivered_at
        if age > datetime.timedelta(days=RETURN_WINDOW_DAYS):
            days_old = age.days
            raise ValidationError(
                "The 7-day return window has closed (delivered %d days ago)."
                % days_old
            )

        # -- 3. one-return-per-item invariant ---------------------------
        # Lock only the ReturnRequest row (not the joined OrderItem).
        existing = (
            ReturnRequest.objects
            .select_for_update(of=("self",))
            .filter(order_item=item)
            .first()
        )
        if existing is not None:
            raise ValidationError(
                "A return request already exists for this item (status: %s)."
                % existing.status
            )

        # -- input validation ------------------------------------------
        valid_reasons = {r.value for r in ReturnReason}
        if reason not in valid_reasons:
            raise ValidationError(
                "Invalid reason '%s'. Allowed: %s."
                % (reason, ", ".join(sorted(valid_reasons)))
            )
        description = (description or "").strip()
        if len(description) < 20:
            raise ValidationError(
                "Description must be at least 20 characters long."
            )

        images = images or []
        if len(images) > MAX_RETURN_EVIDENCE:
            raise ValidationError(
                "You can upload at most %d evidence images."
                % MAX_RETURN_EVIDENCE
            )
        validate_image = ImageValidator(max_size_mb=5)
        for img in images:
            validate_image(img)

        # -- 4. create header + evidence -------------------------------
        ret = ReturnRequest.objects.create(
            order_item=item,
            customer=user,
            return_number=ReturnService.generate_return_number(),
            reason=reason,
            description=description,
            status=ReturnStatus.PENDING,
        )
        for img in images:
            ReturnEvidence.objects.create(return_request=ret, image=img)
        OrderService._sync_order_status(order)

        logger.info(
            "return.initiate ok return_id=%s return_number=%s item_id=%s evidence=%d",
            ret.pk, ret.return_number, item.pk, len(images),
        )
        # Customer-facing email after commit (no mail for rolled-back
        # requests).
        from apps.orders.tasks import notify_return_initiated
        enqueue(notify_return_initiated, str(ret.pk))
        return ret

    # -- 2. approve (vendor) -------------------------------------------
    @staticmethod
    @transaction.atomic
    def approve_return(vendor_profile, return_id, *, vendor_notes: str = "") -> ReturnRequest:
        """Approve a vendor-scoped return request.

        Only valid from :attr:`ReturnStatus.PENDING`. Sets
        ``approved_at`` and stores ``vendor_notes`` when provided.

        Args:
            vendor_profile: The :class:`VendorProfile` of the acting
                vendor; used to scope the lookup.
            return_id: Primary key of the target :class:`ReturnRequest`.
            vendor_notes: Optional free-text notes from the vendor.

        Returns:
            The approved :class:`ReturnRequest` instance (refreshed).

        Raises:
            ValidationError: If the return is not visible to this
                vendor, or its current status is not ``PENDING``.
        """
        ret = ReturnService._lock_return(
            return_id, order_item__vendor=vendor_profile,
        )
        if ret.status != ReturnStatus.PENDING:
            raise ValidationError(
                "Only PENDING returns can be approved (current: %s)."
                % ret.status
            )
        now = timezone.now()
        ret.status = ReturnStatus.APPROVED
        ret.approved_at = now
        if vendor_notes:
            ret.vendor_notes = vendor_notes
        ret.save(update_fields=(
            "status", "approved_at", "vendor_notes", "updated_at",
        ))
        logger.info("return.approve ok return_id=%s", ret.pk)
        from apps.orders.tasks import notify_return_approved
        enqueue(notify_return_approved, str(ret.pk))
        return ret

    # -- 3. reject (vendor) --------------------------------------------
    @staticmethod
    @transaction.atomic
    def reject_return(
        vendor_profile,
        return_id,
        *,
        reason: str,
        vendor_notes: str = "",
    ) -> ReturnRequest:
        """Reject a vendor-scoped return request with a written reason.

        Only valid from :attr:`ReturnStatus.PENDING`. The trimmed
        reason must be at least 5 characters long.

        Args:
            vendor_profile: The :class:`VendorProfile` of the acting
                vendor; used to scope the lookup.
            return_id: Primary key of the target :class:`ReturnRequest`.
            reason: Free-text rejection reason (min 5 characters after
                trimming).
            vendor_notes: Optional free-text notes from the vendor.

        Returns:
            The rejected :class:`ReturnRequest` instance (refreshed).

        Raises:
            ValidationError: If the return is not visible to this
                vendor, its current status is not ``PENDING``, or
                ``reason`` is shorter than 5 characters.
        """
        ret = ReturnService._lock_return(
            return_id, order_item__vendor=vendor_profile,
        )
        if ret.status != ReturnStatus.PENDING:
            raise ValidationError(
                "Only PENDING returns can be rejected (current: %s)."
                % ret.status
            )
        reason_clean = (reason or "").strip()
        if len(reason_clean) < 5:
            raise ValidationError(
                "Rejection reason must be at least 5 characters."
            )
        now = timezone.now()
        ret.status = ReturnStatus.REJECTED
        ret.rejected_at = now
        ret.rejection_reason = reason_clean
        if vendor_notes:
            ret.vendor_notes = vendor_notes
        ret.save(update_fields=(
            "status", "rejected_at", "rejection_reason",
            "vendor_notes", "updated_at",
        ))
        # Without an open return the order goes back to DELIVERED.
        OrderService._sync_order_status(ret.order_item.order)
        logger.info("return.reject ok return_id=%s", ret.pk)
        from apps.orders.tasks import notify_return_rejected
        enqueue(notify_return_rejected, str(ret.pk))
        return ret

    # -- 4. ship back (customer) ---------------------------------------
    @staticmethod
    @transaction.atomic
    def ship_back(user, return_id, *, tracking_number: str) -> ReturnRequest:
        """Customer marks the return package as shipped back to the vendor.

        Only valid from :attr:`ReturnStatus.APPROVED`. The trimmed
        tracking number must be at least 3 characters long.

        Args:
            user: The :class:`CustomUser` (must be the customer who
                opened the return).
            return_id: Primary key of the target :class:`ReturnRequest`.
            tracking_number: Carrier tracking number for the return
                shipment (min 3 characters after trimming).

        Returns:
            The :class:`ReturnRequest` instance with status
            ``SHIPPED_BACK`` (refreshed).

        Raises:
            ValidationError: If the return is not visible to this
                user, its current status is not ``APPROVED``, or the
                tracking number is too short.
        """
        ret = ReturnService._lock_return(return_id, customer=user)
        if ret.status != ReturnStatus.APPROVED:
            raise ValidationError(
                "Returns can only be shipped back after vendor approval "
                "(current: %s)." % ret.status
            )
        tn = (tracking_number or "").strip()
        if len(tn) < 3:
            raise ValidationError(
                "Tracking number looks too short (min 3 chars)."
            )
        now = timezone.now()
        ret.status = ReturnStatus.SHIPPED_BACK
        ret.shipped_back_at = now
        ret.tracking_number_return = tn
        ret.save(update_fields=(
            "status", "shipped_back_at",
            "tracking_number_return", "updated_at",
        ))
        logger.info("return.ship_back ok return_id=%s tn=%s", ret.pk, tn)
        from apps.orders.tasks import notify_return_shipped_back
        enqueue(notify_return_shipped_back, str(ret.pk))
        return ret

    # -- 5. mark received (vendor) -------------------------------------
    @staticmethod
    @transaction.atomic
    def mark_received(vendor_profile, return_id, *, vendor_notes: str = "") -> ReturnRequest:
        """Vendor marks the return package as received.

        Only valid from :attr:`ReturnStatus.SHIPPED_BACK`. Stores
        ``vendor_notes`` when provided.

        Args:
            vendor_profile: The :class:`VendorProfile` of the acting
                vendor; used to scope the lookup.
            return_id: Primary key of the target :class:`ReturnRequest`.
            vendor_notes: Optional free-text notes from the vendor.

        Returns:
            The :class:`ReturnRequest` instance with status
            ``RECEIVED`` (refreshed).

        Raises:
            ValidationError: If the return is not visible to this
                vendor, or its current status is not
                ``SHIPPED_BACK``.
        """
        ret = ReturnService._lock_return(
            return_id, order_item__vendor=vendor_profile,
        )
        if ret.status != ReturnStatus.SHIPPED_BACK:
            raise ValidationError(
                "Only SHIPPED_BACK returns can be marked received "
                "(current: %s)." % ret.status
            )
        now = timezone.now()
        ret.status = ReturnStatus.RECEIVED
        ret.received_at = now
        if vendor_notes:
            ret.vendor_notes = vendor_notes
        ret.save(update_fields=(
            "status", "received_at", "vendor_notes", "updated_at",
        ))
        logger.info("return.mark_received ok return_id=%s", ret.pk)
        from apps.orders.tasks import notify_return_received
        enqueue(notify_return_received, str(ret.pk))
        return ret

    # -- read-side helpers ---------------------------------------------
    @staticmethod
    def list_for_customer(user):
        """Return a queryset of :class:`ReturnRequest` rows opened by ``user``.

        Args:
            user: The :class:`CustomUser` whose returns to list.

        Returns:
            A queryset of :class:`ReturnRequest` rows ordered by
            ``-created_at`` with the order item, vendor, and evidence
            related objects pre-fetched.
        """
        return (
            ReturnRequest.objects
            .filter(customer=user)
            .select_related(
                "order_item", "order_item__order",
                "order_item__vendor", "customer",
            )
            .prefetch_related("evidence")
            .order_by("-created_at")
        )

    @staticmethod
    def list_for_vendor(vendor_profile, status: str | None = None):
        """Return a queryset of :class:`ReturnRequest` rows for a vendor.

        Args:
            vendor_profile: The :class:`VendorProfile` whose returns
                to list.
            status: Optional :class:`ReturnStatus` value to filter by.

        Returns:
            A queryset of :class:`ReturnRequest` rows ordered by
            ``-created_at``.
        """
        qs = (
            ReturnRequest.objects
            .filter(order_item__vendor=vendor_profile)
            .select_related(
                "order_item", "order_item__order",
                "order_item__vendor", "customer",
            )
            .prefetch_related("evidence")
            .order_by("-created_at")
        )
        if status:
            qs = qs.filter(status=status)
        return qs

    @staticmethod
    def list_for_admin(status: str | None = None):
        """Return a queryset of :class:`ReturnRequest` rows for the admin console.

        Args:
            status: Optional :class:`ReturnStatus` value to filter by.

        Returns:
            A queryset of :class:`ReturnRequest` rows ordered by
            ``-created_at``.
        """
        qs = (
            ReturnRequest.objects
            .select_related(
                "order_item", "order_item__order",
                "order_item__vendor", "customer",
            )
            .prefetch_related("evidence")
            .order_by("-created_at")
        )
        if status:
            qs = qs.filter(status=status)
        return qs


# ====================================================================
# OrderAdminService — Module 9 admin order list/detail (read-only)
# ====================================================================
class OrderAdminServiceError(Exception):
    """Typed error for admin-order operations.

    Views read ``exc.http_status`` to map a failure to a DRF response.
    """

    DEFAULT_HTTP_STATUS = 400

    def __init__(
        self,
        code: str,
        message: str,
        *,
        fields: dict | None = None,
        http_status: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields or {}
        self.http_status = http_status or self.DEFAULT_HTTP_STATUS


class OrderAdminService:
    """Business-logic for admin order browsing.

    Per spec §Module 9 (lines 3207-3225) admin order endpoints are
    read-only — list with filters + retrieve by order_number. Status
    transitions stay on the existing :class:`OrderService`.
    """

    @staticmethod
    def list_orders(
        *,
        status: str = "",
        date_from=None,
        date_to=None,
        vendor=None,
        search: str = "",
        ordering: str = "-created_at",
    ):
        """Return an admin-scoped queryset of :class:`Order`.

        * ``status`` must be a valid :class:`OrderStatus` value or empty.
        * ``date_from`` / ``date_to`` are ``date`` objects, both inclusive.
        * ``vendor`` is a :class:`VendorProfile` id; the order must hold at
          least one line from that vendor.
        * ``search`` matches the order number and the customer's email.
        """
        qs = Order.all_objects.select_related("user").prefetch_related(*ORDER_PREFETCH)
        if status:
            if status not in OrderStatus.values:
                raise ValueError("Unknown status: %s" % status)
            qs = qs.filter(status=status)
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)
        if vendor:
            qs = qs.filter(
                Exists(OrderItem.objects.filter(order=OuterRef("pk"), vendor_id=vendor))
            )
        term = search.strip()
        if term:
            qs = qs.filter(
                Q(order_number__icontains=term) | Q(user__email__icontains=term)
            )

        # Only allow orderings on known fields.
        allowed = {"created_at", "total", "status", "order_number"}
        if ordering.removeprefix("-") not in allowed:
            ordering = "-created_at"
        return qs.order_by(ordering, "-pk")

    @staticmethod
    def get_order_by_number(order_number: str):
        """Fetch an :class:`Order` by its human-facing order number."""
        try:
            return (
                Order.all_objects
                .select_related("user")
                .prefetch_related(*ORDER_PREFETCH)
                .get(order_number=order_number)
            )
        except Order.DoesNotExist as exc:
            raise OrderAdminServiceError(
                "not_found",
                "Order not found.",
                fields={"order_number": "No order with that number."},
                http_status=404,
            ) from exc


# ====================================================================
# ReturnAdminService — Module 9 admin override of return flow
# ====================================================================
class ReturnAdminServiceError(OrderAdminServiceError):
    """Typed error for admin return operations. Subclasses
    :class:`OrderAdminServiceError` so the admin views'
    ``except OrderAdminServiceError`` clauses catch it too."""


class ReturnAdminService:
    """The two refund steps, which only admins may take.

    ``process_refund`` starts the refund once the vendor has received the
    item, and ``confirm_refund`` closes the return when the money is sent.
    """

    @staticmethod
    @transaction.atomic
    def process_refund(*, actor, return_id, admin_notes: str = "") -> ReturnRequest:
        """RECEIVED -> REFUND_INITIATED. Repeating it changes nothing."""
        ret = ReturnService._lock_return(return_id)
        if ret.status == ReturnStatus.REFUND_INITIATED:
            return ret
        if ret.status != ReturnStatus.RECEIVED:
            raise ReturnAdminServiceError(
                "invalid_status",
                "Refund can only be processed once the return has been received.",
            )
        ret.status = ReturnStatus.REFUND_INITIATED
        ret.refund_initiated_at = timezone.now()
        if admin_notes:
            ret.admin_notes = admin_notes
        ret.save(update_fields=[
            "status", "refund_initiated_at", "admin_notes", "updated_at",
        ])
        log_action(
            actor=actor, action="return.process_refund", target=ret, reason=admin_notes,
        )
        return ret

    @staticmethod
    @transaction.atomic
    def confirm_refund(*, actor, return_id, admin_notes: str = "") -> ReturnRequest:
        """REFUND_INITIATED -> REFUNDED, then update the order and email the buyer.

        The order's payment only becomes REFUNDED once every line that was
        delivered has been refunded; a partial refund leaves it PAID. If the
        order was never paid, the return closes without claiming a refund.
        """
        ret = ReturnService._lock_return(return_id)
        if ret.status != ReturnStatus.REFUND_INITIATED:
            raise ReturnAdminServiceError(
                "invalid_status",
                "Refund must be initiated before it can be confirmed.",
            )
        order = ret.order_item.order
        paid = order.payment_status == PaymentStatus.PAID
        ret.status = ReturnStatus.REFUNDED
        ret.refunded_at = timezone.now()
        ret.refund_amount = ret.order_item.refundable_amount if paid else None
        if admin_notes:
            ret.admin_notes = admin_notes
        ret.save(update_fields=[
            "status", "refunded_at", "refund_amount", "admin_notes", "updated_at",
        ])
        OrderService._sync_order_status(order)
        if paid:
            OrderService.record_refund(order, ret.refund_amount, "RF-" + ret.return_number)

        log_action(
            actor=actor, action="return.confirm_refund", target=ret, reason=admin_notes,
            metadata={"refund_amount": ret.refund_amount},
        )
        from apps.orders.tasks import notify_return_refunded
        enqueue(notify_return_refunded, str(ret.pk))
        return ret
