// InvoicePage — one order on a sheet of paper. The browser prints it or saves
// it as a PDF; the site's header and footer stay off the paper.
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';

import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import AddressBlock from '@components/orders/AddressBlock';
import { usePageTitle } from '@hooks/usePageTitle';
import NotFoundPage from '@pages/NotFound/NotFoundPage';
import { paths } from '@routes/routePaths';
import { orderService } from '@services/orderService';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDate, formatPrice } from '@utils/formatters';
import { paymentMethod } from '@utils/paymentMethods';

const paymentState = (order) => {
  if (order.payment_status === 'REFUNDED') return `Refunded on ${formatDate(order.refunded_at)}`;
  if (order.payment_status === 'PAID') return `Paid on ${formatDate(order.paid_at)}`;
  return order.status === ORDER_STATUSES.CANCELLED ? 'Cancelled, nothing was paid' : 'Not paid yet';
};

const InvoicePage = () => {
  const { orderNumber } = useParams();
  // Also the file name that the browser suggests for a PDF.
  usePageTitle(`Invoice ${orderNumber} · PCCraft`);
  const { data: order, isPending, error, refetch } = useQuery({
    queryKey: ['orders', 'detail', orderNumber],
    queryFn: () => orderService.getOrder(orderNumber),
  });

  if (error?.response?.status === 404) return <NotFoundPage />;

  return (
    <section className="mx-auto max-w-3xl px-4 py-8 sm:px-6 print:max-w-none print:p-0">
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link
          to={paths.orderDetail(orderNumber)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to the order
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!order}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print or save as PDF
        </button>
      </div>

      {isPending ? (
        <Skeleton className="h-[36rem] w-full" rounded="rounded-xl" />
      ) : error ? (
        <ErrorState title="Could not load this invoice" onRetry={refetch} />
      ) : (
        <Invoice order={order} />
      )}
    </section>
  );
};

const Invoice = ({ order }) => (
  <article className="rounded-xl border border-border bg-surface p-6 text-sm text-text-primary shadow-sm sm:p-10 print:rounded-none print:border-0 print:p-0 print:shadow-none">
    <header className="flex flex-wrap items-start justify-between gap-6">
      <div>
        <p className="font-heading text-xl font-bold">PCCraft Marketplace</p>
        <p className="mt-0.5 text-text-secondary">{window.location.host}</p>
      </div>
      <div className="sm:text-right">
        <h1 className="font-heading text-2xl font-bold">Invoice</h1>
        <p className="mt-0.5 font-mono">{order.order_number}</p>
        <p className="mt-0.5 text-text-secondary">{formatDate(order.created_at)}</p>
      </div>
    </header>

    <div className="mt-8 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
      <div>
        <h2 className="text-text-secondary">Bill and deliver to</h2>
        <AddressBlock address={order.shipping_address} className="mt-1" />
      </div>
      <div>
        <h2 className="text-text-secondary">Payment</h2>
        <p className="mt-1 font-medium">{paymentMethod(order).label}</p>
        <p className="text-text-secondary">{paymentState(order)}</p>
        {order.payment_trx_id && (
          <p className="text-text-secondary">
            Transaction <span className="font-mono">{order.payment_trx_id}</span>
          </p>
        )}
      </div>
    </div>

    <table className="mt-8 w-full">
      <thead>
        <tr className="border-b border-text-primary text-left">
          <th className="py-2 pr-3 font-semibold">Product</th>
          <th className="hidden px-3 py-2 text-right font-semibold sm:table-cell print:table-cell">
            Price
          </th>
          <th className="px-3 py-2 text-right font-semibold">Qty</th>
          <th className="py-2 pl-3 text-right font-semibold">Amount</th>
        </tr>
      </thead>
      <tbody>
        {order.items.map((item) => (
          <tr key={item.id} className="break-inside-avoid border-b border-border align-top">
            <td className="py-3 pr-3">
              <span className="block font-medium">{item.product_name_snapshot}</span>
              <span className="block text-text-secondary">
                Sold by {item.vendor_name}
                {item.item_status === ORDER_STATUSES.CANCELLED && ' · cancelled'}
                {item.item_status === ORDER_STATUSES.RETURNED && ' · returned'}
              </span>
            </td>
            <td className="hidden whitespace-nowrap px-3 py-3 text-right sm:table-cell print:table-cell">
              {formatPrice(item.unit_price)}
            </td>
            <td className="px-3 py-3 text-right">{item.quantity}</td>
            <td className="whitespace-nowrap py-3 pl-3 text-right font-medium">
              {formatPrice(item.line_total)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>

    <dl className="ml-auto mt-4 max-w-xs space-y-1.5 break-inside-avoid">
      <Amount label="Subtotal" value={order.subtotal} />
      <Amount label="Shipping" value={order.shipping_fee} />
      <Amount label="VAT" value={order.tax} />
      {Number(order.discount) > 0 && <Amount label="Discount" value={-order.discount} />}
      <div className="flex justify-between border-t border-text-primary pt-2 text-base font-bold">
        <dt>Total</dt>
        <dd>{formatPrice(order.total)}</dd>
      </div>
      {Number(order.refunded_amount) > 0 && (
        <Amount label="Refunded" value={-order.refunded_amount} />
      )}
    </dl>
  </article>
);

const Amount = ({ label, value }) => (
  <div className="flex justify-between">
    <dt className="text-text-secondary">{label}</dt>
    <dd>{formatPrice(value)}</dd>
  </div>
);

export default InvoicePage;
