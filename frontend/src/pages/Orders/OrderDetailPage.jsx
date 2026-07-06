// OrderDetailPage — Module 4 single order detail.
//
// Per spec §4.x:
//   - Order number + date header
//   - Status stepper (visual timeline using Stepper.jsx)
//   - Items table: thumbnail, name, vendor, qty, unit price, item total, item status badge
//   - Shipping address card (from snapshot)
//   - Price summary card
//   - "Cancel Order" button (only if status PENDING or CONFIRMED) → confirm dialog
//   - "Request Return" button per item (only if status DELIVERED and within 7 days)
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CreditCard,
  Smartphone,
  Truck,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { useOrderStore } from '@context/useOrderStore';
import { usePageTitle } from '@hooks/usePageTitle';
import EmptyState from '@components/common/EmptyState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import Stepper from '@components/common/Stepper';
import PaymentMethodModal from '@components/payments/PaymentMethodModal';
import ReturnRequestModal from './ReturnRequestModal';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDate, formatDateTime, formatPrice } from '@utils/formatters';
import { paths } from '@routes/routePaths';

// Full status timeline shown to the customer on the OrderDetailPage.
// The customer wants to see their order's complete progress at a
// glance, so all six steps live on a single horizontal lane:
//
//   CUSTOMER CHECKOUT (step 1, driven by the buyer):
//     1. Order placed      — always hit the moment the buyer clicks
//                            "Place order" on the CheckoutPage.
//                            (Cash-on-delivery payment is *not* its
//                            own step — the vendor collects on
//                            delivery, so it slots into step 6.)
//
//   VENDOR FULFILMENT (steps 2-5, driven by the vendor):
//     2. Confirmed         — vendor accepted the order
//     3. Processing        — picking & packing
//     4. Shipped           — handed to courier
//     5. Delivered         — courier handoff complete (and COD
//                            collected, if applicable)
//
// The ``currentStepIdx`` memo below drives the active step from the
// parent status, and the PaymentLane sub-component renders the
// "money side" alongside the stepper so the buyer can see payment
// state at a glance (Cash-on-Delivery pending / Paid / Refunded).
const TIMELINE = [
  { key: 'ORDER_PLACED',     title: 'Order placed',     subtitle: 'We received your order' },
  { key: ORDER_STATUSES.CONFIRMED,  title: 'Confirmed',  subtitle: 'Vendor accepted' },
  { key: ORDER_STATUSES.PROCESSING, title: 'Processing', subtitle: 'Picking & packing' },
  { key: ORDER_STATUSES.SHIPPED,    title: 'Shipped',    subtitle: 'On the way' },
  { key: ORDER_STATUSES.DELIVERED,  title: 'Delivered',  subtitle: 'Completed' },
];

// 7-day return window per spec §5.
const RETURN_WINDOW_DAYS = 7;

// Defensive helpers — never let an unexpected object reach a JSX child.
const safeStr = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return '[object]';
    }
  }
  return String(v);
};

const OrderDetailPage = () => {
  usePageTitle('Order · PCCraft');
  const { orderNumber } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const currentOrder = useOrderStore((s) => s.currentOrder);
  const fetchOrder = useOrderStore((s) => s.fetchOrder);
  const cancelOrder = useOrderStore((s) => s.cancelOrder);
  const ordersLoading = useOrderStore((s) => s.ordersLoading);
  const ordersError = useOrderStore((s) => s.ordersError);

  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [returnModalItem, setReturnModalItem] = useState(null);
  // `paymentModal` holds the gateway to charge -- one of BKASH / NAGAD / CARD.
  // null = modal closed.
  const [paymentModal, setPaymentModal] = useState(null);

  useEffect(() => {
    if (!orderNumber) return;
    fetchOrder(orderNumber).catch(() => {});
  }, [orderNumber, fetchOrder]);

  // Clear stale state when navigating to a different order.
  useEffect(() => () => setConfirmCancel(false), [orderNumber]);

  const order = currentOrder?.order_number === orderNumber ? currentOrder : null;
  const status = order?.status;
  const items = order?.items || [];
  const address = order?.shipping_address || {};
  const isCancellable = order?.can_cancel === true;
  const isCancelled = status === ORDER_STATUSES.CANCELLED;
  const isReturned =
    status === ORDER_STATUSES.RETURNED ||
    status === ORDER_STATUSES.RETURN_REQUESTED;

  // One-time diagnostic log to capture the live order shape on the next reload.
  // If currentOrder is ever set to the API error envelope ({code, message}),
  // the dev console will show it directly.
  useEffect(() => {
  console.log('[OrderDetailPage] order shape:', order);
  console.log('[OrderDetailPage] ordersError shape:', ordersError);
  }, []); // run once on mount

  // Payment-method-aware branched state (Phase B).
  //
  // Before Phase B there was a single ``isPayable`` boolean that
  // doubled as "Pay-now target visible" and "Confirm cash button
  // visible". With Phase B the customer no longer confirms COD
  // receipt (vendor is the sole authority), so we split that into
  // two clean flags:
  //
  //   needsPayment : payment_status is still PENDING and the method
  //                  is NOT COD. The PaymentLane stripe shows a
  //                  "Complete payment" CTA when this is true.
  //   canPayNow    : needsPayment AND the parent order is in a
  //                  payable status (pre-shipment). Lets us keep
  //                  Pay-now visible while a CONFIRMED order still
  //                  has an outstanding balance.
  //
  // The PaymentLane + action panel both depend on these flags; the
  // legacy ``isPayable`` is gone entirely.
  const paymentMethod = (order?.payment_method || 'COD').toUpperCase();
  const isCOD = paymentMethod === 'COD';
  const paymentStatus = order?.payment_status || 'PENDING';
  const isPaid = paymentStatus === 'PAID';
  const isRefunded = paymentStatus === 'REFUNDED';
  const needsPayment = paymentStatus === 'PENDING' && !isCOD;
  const canPayNow =
    needsPayment &&
    [
      ORDER_STATUSES.PENDING_PAYMENT,
      ORDER_STATUSES.CONFIRMED,
      ORDER_STATUSES.PROCESSING,
      ORDER_STATUSES.SHIPPED,
      ORDER_STATUSES.OUT_FOR_DELIVERY,
    ].includes(status);

  // Auto-open the payment modal when the page is reached via a
  // `?pay=BKASH|NAGAD|CARD` query param (used by CheckoutPage so the
  // user lands straight in the gateway flow).
  useEffect(() => {
    if (!order) return;
    const want = searchParams.get('pay');
    if (!want) return;
    const method = want.toUpperCase();
    if (!['BKASH', 'NAGAD', 'CARD'].includes(method)) return;
    if (isPaid || !canPayNow) return;
    if (isCOD) return; // COD orders are paid on delivery — never open the gateway modal.
    setPaymentModal(method);
    // Strip the query so a refresh doesn't reopen the modal.
    const next = new URLSearchParams(searchParams);
    next.delete('pay');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.order_number, searchParams.get('pay')]);

  // 5-step timeline progress.
  //
  // Values are 1-indexed to match Stepper's expectation: 1 = "Order
  // placed" is lit immediately because the order row exists in the
  // database; 5 = "Delivered" once the parent status flips. Anything
  // <=0 collapses the stepper to its empty state (cancelled orders).
  //
  //   1 = Order placed
  //   2 = Confirmed       (vendor accepted)
  //   3 = Processing
  //   4 = Shipped
  //   5 = Delivered
  //
  // We never *clear* a step backward: once a step is lit it stays lit
  // even if the parent status is later edited.
  const currentStepIdx = useMemo(() => {
    if (!status) return 1; // row exists -> "Order placed" is the floor
    if (isCancelled) return 0;
    // RETURN_REQUESTED still rides the DELIVERED rail; RETURNED
    // collapses to delivered.
    if (isReturned) return 5; // all done visually
    let idx = 1;
    const s = status;
    if (
      s === ORDER_STATUSES.CONFIRMED ||
      s === ORDER_STATUSES.PROCESSING ||
      s === ORDER_STATUSES.SHIPPED ||
      s === ORDER_STATUSES.OUT_FOR_DELIVERY ||
      s === ORDER_STATUSES.DELIVERED
    ) {
      idx = Math.max(idx, 2);
    }
    if (
      s === ORDER_STATUSES.PROCESSING ||
      s === ORDER_STATUSES.SHIPPED ||
      s === ORDER_STATUSES.OUT_FOR_DELIVERY ||
      s === ORDER_STATUSES.DELIVERED
    ) {
      idx = Math.max(idx, 3);
    }
    if (
      s === ORDER_STATUSES.SHIPPED ||
      s === ORDER_STATUSES.OUT_FOR_DELIVERY ||
      s === ORDER_STATUSES.DELIVERED
    ) {
      idx = Math.max(idx, 4);
    }
    if (s === ORDER_STATUSES.DELIVERED) idx = 5;
    return idx;
  }, [status, isCancelled, isReturned]);

  const isReturnable = (item) => {
    if (item?.item_status !== ORDER_STATUSES.DELIVERED) return false;
    const deliveredAt = item?.delivered_at || order?.delivered_at;
    if (!deliveredAt) return false;
    const deliveredDate = new Date(deliveredAt);
    if (Number.isNaN(deliveredDate.getTime())) return false;
    const ageMs = Date.now() - deliveredDate.getTime();
    const ageDays = ageMs / (1000 * 60 * 60 * 24);
    return ageDays <= RETURN_WINDOW_DAYS;
  };

  const onCancel = async () => {
    setCancelling(true);
    try {
      await cancelOrder(orderNumber);
      toast.success('Order cancelled.');
      setConfirmCancel(false);
    } catch (err) {
      // interceptor handles toast
    } finally {
      setCancelling(false);
    }
  };

  // ── render ─────────────────────────────────────────────────────
  if (ordersLoading && !order) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <Skeleton className="mb-6 h-6 w-32" />
        <Skeleton className="mb-4 h-8 w-64" />
        <div className="space-y-4">
          <Skeleton className="h-32 w-full" rounded="rounded-xl" />
          <Skeleton className="h-48 w-full" rounded="rounded-xl" />
        </div>
      </section>
    );
  }

  if (!order) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => navigate(paths.orders())}
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to orders
        </button>
        <EmptyState
          title="Order not found"
          description={
            ordersError
              ? `We couldn't load order ${safeStr(orderNumber)}.`
              : `Order ${safeStr(orderNumber)} does not exist or does not belong to you.`
          }
          actionLabel="View all orders"
          onAction={() => navigate(paths.orders())}
        />
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={() => navigate(paths.orders())}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to orders
      </button>

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">
            Order <span className="font-mono">{safeStr(order.order_number)}</span>
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Placed on {formatDateTime(order.created_at)}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {/* Timeline — full 6-step status so the customer sees their
          complete order progress at a glance. */}
      {!isCancelled ? (
        <div className="mt-8 rounded-xl border border-border bg-surface p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-text-secondary">
            Status timeline
          </h2>
          <Stepper steps={TIMELINE} currentStep={currentStepIdx} />

          {/* Payment lane (Phase B) — surfaces method + trx + status
              alongside the stepper so the buyer can see "money has
              moved" at a glance. The CTA here mirrors the one in the
              action panel below; both flip on ``canPayNow``. */}
          <PaymentLane
            order={order}
            isCOD={isCOD}
            isPaid={isPaid}
            isRefunded={isRefunded}
            canPayNow={canPayNow}
            onOpenPay={(method) => setPaymentModal(method)}
          />

          {safeStr(order.tracking_number) && (
            <p className="mt-4 flex items-center gap-2 text-xs text-text-secondary">
              <Truck className="h-3.5 w-3.5" />
              Tracking number:{' '}
              <span className="font-mono font-semibold text-text-primary">
                {safeStr(order.tracking_number)}
              </span>
            </p>
          )}
        </div>
      ) : (
        <div className="mt-8 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          This order was cancelled
          {safeStr(order.cancelled_at) ? ` on ${formatDate(order.cancelled_at)}` : ''}
          {isRefunded && safeStr(order.refunded_at)
            ? `. Refund of ${formatPrice(order.total_amount || order.total)} processed${
                safeStr(order.refund_reference) ? ` (${safeStr(order.refund_reference)})` : ''
              }.`
            : '.'}
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {/* Items */}
          <div className="rounded-xl border border-border bg-surface shadow-sm">
            <header className="border-b border-border px-5 py-3 text-sm font-semibold uppercase tracking-wide text-text-secondary">
              Items ({items.length})
            </header>
            <ul className="divide-y divide-border">
              {items.map((it) => {
                const unitPrice = Number(it.unit_price ?? 0);
                const qty = Number(it.quantity ?? 0);
                const lineTotal = Number(it.line_total ?? unitPrice * qty);
                return (
                  <li key={it.id} className="flex items-start gap-4 px-5 py-4">
                    <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-md border border-border bg-surface-50">
                      {it.primary_image_url ? (
                        <img
                          src={it.primary_image_url}
                          alt={safeStr(it.product_name_snapshot)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full" />
                      )}
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-text-primary">
                        {safeStr(it.product_name_snapshot) || 'Product'}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        Vendor: {safeStr(it.vendor_name) || 'PCCraft'}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {formatPrice(unitPrice)} × {qty}
                      </p>
                      <div className="mt-2">
                        <StatusBadge status={it.item_status} size="sm" />
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-text-primary">
                        {formatPrice(lineTotal)}
                      </p>
                      {isReturnable(it) ? (
                        <button
                          type="button"
                          onClick={() => setReturnModalItem(it)}
                          className="mt-2 inline-block text-[11px] font-medium text-accent-600 hover:underline"
                        >
                          Request return
                        </button>
                      ) : it.item_status === ORDER_STATUSES.DELIVERED ? (
                        <p className="mt-2 text-[11px] text-text-secondary">
                          Return window closed
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Shipping address (snapshot) */}
          {address && (address.full_name || address.street_address) && (
            <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-text-secondary">
                Shipping address
              </h3>
              <p className="mt-2 text-sm font-medium text-text-primary">
                {safeStr(address.full_name)}
              </p>
              <p className="text-sm text-text-secondary">{safeStr(address.phone)}</p>
              <p className="mt-1 text-sm text-text-secondary">
                {safeStr(address.street_address)}
                {safeStr(address.address_line2) ? `, ${safeStr(address.address_line2)}` : ''}
                <br />
                {safeStr(address.city)}
                {safeStr(address.district) ? `, ${safeStr(address.district)}` : ''}{' '}
                {safeStr(address.postal_code)}
              </p>
            </div>
          )}

          {/* Action row — payment CTA (Phase B: only Pay-now; COD closure
              is vendor-authority) + Cancel */}
          {(canPayNow || isCancellable) && (
            <div className="flex flex-wrap justify-end gap-2">
              <PaymentAction
                order={order}
                canPayNow={canPayNow}
                onOpenPay={(method) => setPaymentModal(method)}
              />
              {isCancellable && (
                !confirmCancel ? (
                  <button
                    type="button"
                    onClick={() => setConfirmCancel(true)}
                    className="inline-flex items-center gap-2 rounded-md border border-danger bg-surface px-4 py-2 text-sm font-semibold text-danger hover:bg-red-50"
                  >
                    <Ban className="h-4 w-4" />
                    Cancel order
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-danger bg-red-50 px-3 py-2 text-sm text-red-700">
                    <span>Cancel this order? Stock will be restored.</span>
                    <button
                      type="button"
                      onClick={onCancel}
                      disabled={cancelling}
                      className="rounded-md bg-danger px-3 py-1 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-60"
                    >
                      {cancelling ? 'Cancelling…' : 'Yes, cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancel(false)}
                      disabled={cancelling}
                      className="rounded-md border border-border bg-surface px-3 py-1 text-xs font-medium text-text-primary"
                    >
                      Keep order
                    </button>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Price summary */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <h3 className="font-heading text-base font-semibold text-text-primary">
              Price summary
            </h3>
            <dl className="mt-3 space-y-2 text-sm">
              <SummaryRow label="Subtotal" value={formatPrice(order.subtotal)} />
              <SummaryRow label="Shipping" value={formatPrice(order.shipping_fee)} />
              <SummaryRow label="VAT" value={formatPrice(order.tax)} />
              {Number(order.discount) > 0 && (
                <SummaryRow
                  label="Discount"
                  value={`-${formatPrice(order.discount)}`}
                  valueClass="text-emerald-600"
                />
              )}
              <div className="mt-2 flex justify-between border-t border-border pt-3 text-base">
                <dt className="font-semibold text-text-primary">Total</dt>
                <dd className="font-bold text-text-primary">
                  {formatPrice(order.total)}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-text-secondary">
              Payment:{' '}
              <span className="font-medium text-text-primary">
                {paymentMethodLabel(order?.payment_method)}
              </span>
              {' · '}
              <span
                className={`font-medium ${
                  isRefunded
                    ? 'text-slate-600'
                    : order.payment_status === 'PAID'
                    ? 'text-emerald-600'
                    : 'text-amber-600'
                }`}
              >
                {isRefunded ? 'Refunded' : order.payment_status === 'PAID' ? 'Paid' : 'Pending'}
              </span>
              {safeStr(order.paid_at) && (
                <> on {formatDate(order.paid_at)}</>
              )}
              {safeStr(order.refunded_at) && (
                <>
                  {safeStr(order.paid_at) ? ' / refunded' : 'Refunded'} on{' '}
                  {formatDate(order.refunded_at)}
                </>
              )}
              {order.payment_status === 'PAID' && safeStr(order.payment_trx_id) && (
                <> · trx <span className="font-mono">{safeStr(order.payment_trx_id)}</span></>
              )}
              {isRefunded && safeStr(order.refund_reference) && (
                <>
                  {' · '}
                  <span className="font-mono">{safeStr(order.refund_reference)}</span>
                </>
              )}
              {isCOD &&
                !isPaid &&
                !isRefunded &&
                status !== ORDER_STATUSES.DELIVERED && (
                  <span className="text-text-secondary">
                    {' '}
                    · {formatPrice(order.total_amount || order.total)} to be collected on
                    delivery
                  </span>
                )}
            </p>
            {safeStr(order.notes) && (
              <p className="mt-2 text-[11px] text-text-secondary">
                Notes: <span className="font-medium">{safeStr(order.notes)}</span>
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Return request modal — opened by "Request return" on a delivered item */}
      <ReturnRequestModal
        open={!!returnModalItem}
        item={returnModalItem}
        onClose={() => setReturnModalItem(null)}
        onCreated={(returnId) => {
          setReturnModalItem(null);
          if (returnId) navigate(paths.returnDetail(returnId));
        }}
      />

      {/* Online payment modal (bKash / Nagad / Card) */}
      <PaymentMethodModal
        open={paymentModal !== null}
        paymentMethod={paymentModal || 'BKASH'}
        orderNumber={orderNumber}
        amount={formatPrice(order?.total_amount || order?.total || 0)}
        onPaid={() => setPaymentModal(null)}
        onClose={() => setPaymentModal(null)}
      />
    </section>
  );
};

const SummaryRow = ({ label, value, valueClass = '' }) => (
  <div className="flex justify-between text-text-secondary">
    <dt>{label}</dt>
    <dd className={`font-medium ${valueClass || 'text-text-primary'}`}>{value}</dd>
  </div>
);

const PAYMENT_METHOD_LABEL = {
  COD: 'Cash on Delivery',
  BKASH: 'bKash',
  NAGAD: 'Nagad',
  CARD: 'Credit / Debit Card',
};

const paymentMethodLabel = (raw) => {
  const key = (raw || 'COD').toUpperCase();
  return PAYMENT_METHOD_LABEL[key] || raw || 'COD';
};

const PAYMENT_METHOD_ICON = {
  BKASH: { Icon: Smartphone, accent: '#E2136E' },
  NAGAD: { Icon: Smartphone, accent: '#EE2A24' },
  CARD: { Icon: CreditCard, accent: '#2563EB' },
  COD: { Icon: Truck, accent: '#0EA5E9' },
};

const PaymentAction = ({
  order,
  canPayNow,
  onOpenPay,
}) => {
  // Phase B: the action panel only renders a CTA for ``canPayNow``
  // (i.e. a still-pending online order in a payable status). Every
  // other state — COD pending, COD collected, online paid, refunded,
  // cancelled — is rendered as a read-only badge inside ``PaymentLane``
  // above; the customer should never see a "Confirm cash received"
  // button (vendor is the sole authority on COD closure).
  if (!canPayNow) return null;

  const rawMethod = (order?.payment_method || 'COD').toUpperCase();
  const methodLabel = paymentMethodLabel(rawMethod);
  const { Icon, accent } = PAYMENT_METHOD_ICON[rawMethod] || {
    Icon: Wallet,
    accent: '#0F766E',
  };
  return (
    <button
      type="button"
      onClick={() => onOpenPay(rawMethod)}
      className="inline-flex items-center gap-2 rounded-md border bg-surface px-4 py-2 text-sm font-semibold hover:opacity-90"
      style={{ borderColor: accent, color: accent }}
    >
      <Icon className="h-4 w-4" />
      Pay now via {methodLabel} · {formatPrice(order?.total_amount || order?.total || 0)}
    </button>
  );
};

// PaymentLane — single source of truth for the "money side" of an
// order. Renders one of five flavours:
//
//   1. COD + PENDING         → sky "Cash on delivery · ৳X on arrival"
//   2. COD + PAID            → emerald "Paid in cash on delivery"
//   3. Online + PENDING      → amber "Complete payment" + CTA
//   4. Online + PAID         → emerald "Paid via X · trx · date"
//   5. REFUNDED (any)        → slate "Refunded on X · RFN-..."
//
// The CTA in flavour 3 mirrors the one in the action panel; either
// surface is enough to drive a customer through the gateway modal.
const PaymentLane = ({ order, isCOD, isPaid, isRefunded, canPayNow, onOpenPay }) => {
  const rawMethod = (order?.payment_method || 'COD').toUpperCase();
  const methodLabel = paymentMethodLabel(rawMethod);
  const total = formatPrice(order?.total_amount || order?.total || 0);

  // Refunded takes precedence — supersedes paid / pending.
  if (isRefunded) {
    return (
      <div
        className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 px-4 py-3 text-sm"
        data-testid="payment-lane-refunded"
      >
        <div className="flex items-center gap-2 text-slate-700">
          <CheckCircle2 className="h-4 w-4" />
          <span className="font-semibold">Refunded</span>
          {safeStr(order?.refunded_at) ? ` on ${formatDate(order.refunded_at)}` : ''}
          {safeStr(order?.refund_reference) ? (
            <span className="text-text-secondary">
              · <span className="font-mono">{safeStr(order.refund_reference)}</span>
            </span>
          ) : null}
          <span className="text-text-secondary">· {methodLabel}</span>
        </div>
      </div>
    );
  }

  if (isCOD) {
    return (
      <div
        className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-3 text-sm ${
          isPaid
            ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
            : 'border-sky-400 bg-sky-50 text-sky-700'
        }`}
        data-testid="payment-lane-cod"
      >
        <div className="flex items-center gap-2 font-semibold">
          <Truck className="h-4 w-4" />
          {isPaid ? (
            <>
              Paid in cash on delivery
              {safeStr(order?.paid_at) ? ` on ${formatDate(order.paid_at)}` : ''}
            </>
          ) : (
            <>
              Cash on delivery · {total} on arrival
              <span className="font-normal text-text-secondary">
                · vendor will collect
              </span>
            </>
          )}
        </div>
      </div>
    );
  }

  // Online methods.
  if (isPaid) {
    return (
      <div
        className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        data-testid="payment-lane-paid"
      >
        <div className="flex flex-wrap items-center gap-2 font-semibold">
          <CheckCircle2 className="h-4 w-4" />
          Paid via {methodLabel}
          {safeStr(order?.paid_at) ? ` on ${formatDate(order.paid_at)}` : ''}
          {safeStr(order?.payment_trx_id) ? (
            <span className="font-mono text-text-secondary">
              · trx {safeStr(order.payment_trx_id)}
            </span>
          ) : null}
          {safeStr(order?.payment_gateway) ? (
            <span className="text-text-secondary">· {safeStr(order.payment_gateway)}</span>
          ) : null}
        </div>
      </div>
    );
  }

  // Online + PENDING + payable → amber "Complete payment" with CTA.
  const { Icon, accent } = PAYMENT_METHOD_ICON[rawMethod] || {
    Icon: Wallet,
    accent: '#0F766E',
  };
  return (
    <div
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-800"
      data-testid="payment-lane-pending"
    >
      <div className="flex items-center gap-2 font-semibold">
        <Icon className="h-4 w-4" style={{ color: accent }} />
        Complete payment of {total} via {methodLabel}
        <span className="font-normal text-text-secondary">
          · order is on hold until paid
        </span>
      </div>
      {canPayNow && (
        <button
          type="button"
          onClick={() => onOpenPay(rawMethod)}
          className="inline-flex items-center gap-1.5 rounded-md bg-surface px-3 py-1.5 text-xs font-semibold hover:opacity-90"
          style={{ border: `1px solid ${accent}`, color: accent }}
        >
          <Icon className="h-3.5 w-3.5" />
          Pay now
        </button>
      )}
    </div>
  );
};

export default OrderDetailPage;