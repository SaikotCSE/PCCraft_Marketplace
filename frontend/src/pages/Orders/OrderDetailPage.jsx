// OrderDetailPage — one order of the signed-in customer: progress, payment,
// items, and what can still be done with it (pay, cancel, return).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CheckCircle2, FileText, Truck } from 'lucide-react';
import toast from 'react-hot-toast';

import ConfirmDialog from '@components/common/ConfirmDialog';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import Stepper from '@components/common/Stepper';
import AddressBlock from '@components/orders/AddressBlock';
import BuyAgainButton from '@components/orders/BuyAgainButton';
import PaymentMethodModal from '@components/payments/PaymentMethodModal';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { orderService } from '@services/orderService';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDate, formatDateTime, formatPrice } from '@utils/formatters';
import { orderStatusLabel } from '@utils/orders';
import { paymentMethod } from '@utils/paymentMethods';
import ProductImage from '@components/products/ProductImage';
import ReturnRequestModal from './ReturnRequestModal';

const TIMELINE = [
  { title: 'Order placed', subtitle: 'We received it' },
  { title: 'Confirmed', subtitle: 'Ready to prepare' },
  { title: 'Processing', subtitle: 'Picking & packing' },
  { title: 'Shipped', subtitle: 'On the way' },
  { title: 'Delivered', subtitle: 'Completed' },
];

// The step that is highlighted; everything before it counts as done.
const CURRENT_STEP = {
  [ORDER_STATUSES.PENDING_PAYMENT]: 1,
  [ORDER_STATUSES.CONFIRMED]: 2,
  [ORDER_STATUSES.PROCESSING]: 3,
  [ORDER_STATUSES.SHIPPED]: 4,
  [ORDER_STATUSES.OUT_FOR_DELIVERY]: 4,
};
const ALL_DONE = TIMELINE.length + 1;

const OrderDetailPage = () => {
  usePageTitle('Order · PCCraft');
  const { orderNumber } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [returnItem, setReturnItem] = useState(null);
  const [paying, setPaying] = useState(false);

  const { data: order, isPending, error, refetch } = useQuery({
    queryKey: ['orders', 'detail', orderNumber],
    queryFn: () => orderService.getOrder(orderNumber),
  });

  const showOrder = (updated) => {
    queryClient.setQueryData(['orders', 'detail', orderNumber], updated);
    queryClient.invalidateQueries({ queryKey: ['orders', 'list'] });
  };

  const cancel = useMutation({
    mutationFn: () => orderService.cancelOrder(orderNumber),
    onSuccess: (updated) => {
      showOrder(updated);
      toast.success('Order cancelled.');
    },
    onSettled: () => setConfirmCancel(false),
  });

  const isCancelled = order?.status === ORDER_STATUSES.CANCELLED;
  const canPay =
    Boolean(order) &&
    order.payment_method !== 'COD' &&
    order.payment_status === 'PENDING' &&
    !isCancelled;

  // Checkout sends buyers here with `?pay=1` to pay right away.
  const wantsToPay = searchParams.has('pay');
  useEffect(() => {
    if (!order || !wantsToPay) return;
    if (canPay) setPaying(true);
    setSearchParams({}, { replace: true });
  }, [order, wantsToPay, canPay, setSearchParams]);

  const backLink = (
    <Link
      to={paths.orders()}
      className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      Back to orders
    </Link>
  );

  if (isPending || error) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        {backLink}
        {isPending ? (
          <div className="space-y-4">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-32 w-full" rounded="rounded-xl" />
            <Skeleton className="h-48 w-full" rounded="rounded-xl" />
          </div>
        ) : error.response?.status === 404 ? (
          <EmptyState
            title="Order not found"
            description={`There is no order ${orderNumber} in your account.`}
            actionLabel="View all orders"
            onAction={() => navigate(paths.orders())}
          />
        ) : (
          <ErrorState title="Could not load this order" onRetry={refetch} />
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {backLink}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">
            Order <span className="font-mono">{order.order_number}</span>
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Placed on {formatDateTime(order.created_at)}
          </p>
        </div>
        <StatusBadge status={order.status} label={orderStatusLabel(order)} />
      </div>

      <div className="mt-8 rounded-xl border border-border bg-surface p-5 shadow-sm">
        {isCancelled ? (
          <p className="text-sm font-medium text-danger-700">
            This order was cancelled
            {order.cancelled_at ? ` on ${formatDate(order.cancelled_at)}` : ''}.
          </p>
        ) : (
          <>
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-text-secondary">
              Progress
            </h2>
            <Stepper steps={TIMELINE} currentStep={CURRENT_STEP[order.status] ?? ALL_DONE} />
          </>
        )}
        <PaymentLine order={order} canPay={canPay} onPay={() => setPaying(true)} />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-surface shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-text-secondary">
                Items ({order.items.length})
              </h2>
              <BuyAgainButton items={order.items} />
            </div>
            <ul className="divide-y divide-border">
              {order.items.map((item) => (
                <OrderLine key={item.id} item={item} onReturn={() => setReturnItem(item)} />
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-text-secondary">
              Delivery address
            </h2>
            <AddressBlock address={order.shipping_address} className="mt-2" />
          </div>

          {order.can_cancel && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="inline-flex items-center gap-2 rounded-md border border-danger bg-surface px-4 py-2 text-sm font-semibold text-danger-700 hover:bg-red-50"
              >
                <Ban className="h-4 w-4" />
                Cancel order
              </button>
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <h2 className="font-heading text-base font-semibold text-text-primary">
              Price summary
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <SummaryRow label="Subtotal" value={formatPrice(order.subtotal)} />
              <SummaryRow label="Shipping" value={formatPrice(order.shipping_fee)} />
              <SummaryRow label="VAT" value={formatPrice(order.tax)} />
              {Number(order.discount) > 0 && (
                <SummaryRow label="Discount" value={`-${formatPrice(order.discount)}`} />
              )}
              <div className="flex justify-between border-t border-border pt-3 text-base">
                <dt className="font-semibold text-text-primary">Total</dt>
                <dd className="font-bold text-text-primary">{formatPrice(order.total)}</dd>
              </div>
              {Number(order.refunded_amount) > 0 && (
                <SummaryRow label="Refunded" value={formatPrice(order.refunded_amount)} />
              )}
            </dl>
            {order.notes && (
              <p className="mt-3 text-xs text-text-secondary">
                Your note: <span className="font-medium">{order.notes}</span>
              </p>
            )}
            <Link
              to={paths.orderInvoice(order.order_number)}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-600 hover:underline"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              View invoice
            </Link>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => cancel.mutate()}
        loading={cancel.isPending}
        title="Cancel this order?"
        description={
          order.payment_status === 'PAID'
            ? `We will refund ${formatPrice(order.total - order.refunded_amount)}.`
            : 'This cannot be undone.'
        }
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
      />

      <ReturnRequestModal
        item={returnItem}
        onClose={() => setReturnItem(null)}
        onCreated={(created) => {
          queryClient.invalidateQueries({ queryKey: ['orders'] });
          queryClient.invalidateQueries({ queryKey: ['returns'] });
          navigate(paths.returnDetail(created.id));
        }}
      />

      <PaymentMethodModal
        open={paying}
        order={order}
        onClose={() => setPaying(false)}
        onPaid={(updated) => {
          showOrder(updated);
          setPaying(false);
          toast.success('Payment received.');
        }}
      />
    </section>
  );
};

const OrderLine = ({ item, onReturn }) => (
  <li className="flex items-start gap-4 px-5 py-4">
    <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-md border border-border bg-surface-50">
      <ProductImage src={item.primary_image_url} />
    </div>
    <div className="min-w-0 flex-1">
      {item.product_slug ? (
        <Link
          to={paths.productDetail(item.product_slug)}
          className="text-sm font-medium text-text-primary hover:text-accent-600 hover:underline"
        >
          {item.product_name_snapshot}
        </Link>
      ) : (
        <p className="text-sm font-medium text-text-primary">{item.product_name_snapshot}</p>
      )}
      <p className="mt-0.5 text-xs text-text-secondary">Sold by {item.vendor_name}</p>
      <p className="mt-0.5 text-xs text-text-secondary">
        {formatPrice(item.unit_price)} × {item.quantity}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <StatusBadge status={item.item_status} size="sm" />
        {item.tracking_number && (
          <span className="inline-flex items-center gap-1 text-xs text-text-secondary">
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            Tracking <span className="font-mono">{item.tracking_number}</span>
          </span>
        )}
      </div>
    </div>
    <div className="text-right">
      <p className="text-sm font-semibold text-text-primary">{formatPrice(item.line_total)}</p>
      {item.return_request_id ? (
        <Link
          to={paths.returnDetail(item.return_request_id)}
          className="mt-2 inline-block text-xs font-medium text-accent-600 hover:underline"
        >
          View return
        </Link>
      ) : item.can_return ? (
        <button
          type="button"
          onClick={onReturn}
          className="mt-2 text-xs font-medium text-accent-600 hover:underline"
        >
          Request return
        </button>
      ) : item.item_status === ORDER_STATUSES.DELIVERED ? (
        <p className="mt-2 text-xs text-text-secondary">Return window closed</p>
      ) : null}
    </div>
  </li>
);

/** What happened, or still has to happen, to the money. */
const PaymentLine = ({ order, canPay, onPay }) => {
  const { label, Icon, accent } = paymentMethod(order);
  const isCancelled = order.status === ORDER_STATUSES.CANCELLED;
  const isRefunded = order.payment_status === 'REFUNDED';
  const isPaid = order.payment_status === 'PAID';

  let text;
  if (isRefunded) {
    text = `Refunded ${formatPrice(order.refunded_amount)}`;
    if (order.refunded_at) text += ` on ${formatDate(order.refunded_at)}`;
  } else if (isPaid) {
    text = `Paid · ${label}`;
    if (order.paid_at) text += ` on ${formatDate(order.paid_at)}`;
  } else if (isCancelled) {
    text = 'Nothing was paid.';
  } else if (canPay) {
    text = `Pay ${formatPrice(order.total)} with ${label}. We prepare your order once it's paid.`;
  } else {
    text = `${label} · have ${formatPrice(order.total)} ready when it arrives`;
  }
  const reference = isRefunded ? order.refund_reference : isPaid ? order.payment_trx_id : '';

  return (
    <div
      className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
        canPay
          ? 'border-amber-400 bg-amber-50 text-amber-900'
          : isPaid
            ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
            : 'border-border bg-surface-50 text-text-primary'
      }`}
    >
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {isPaid || isRefunded ? (
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Icon className="h-4 w-4" aria-hidden="true" />
        )}
        {text}
        {reference && <span className="font-mono text-xs font-normal">{reference}</span>}
      </p>
      {canPay && (
        <button
          type="button"
          onClick={onPay}
          className="rounded-md px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
          style={{ backgroundColor: accent }}
        >
          Pay now
        </button>
      )}
    </div>
  );
};

const SummaryRow = ({ label, value }) => (
  <div className="flex justify-between text-text-secondary">
    <dt>{label}</dt>
    <dd className="font-medium text-text-primary">{value}</dd>
  </div>
);

export default OrderDetailPage;
