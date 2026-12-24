// AdminOrdersPage — every order on the platform (read-only), with filters
// and a dialog for the details.
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loader2, Package, Truck, X } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Modal from '@components/common/Modal';
import Skeleton from '@components/common/Skeleton';
import StatusBadge, { humanise } from '@components/common/StatusBadge';
import { DateField, SearchField, SortToggle } from '@components/common/TableFilters';
import AddressBlock from '@components/orders/AddressBlock';
import Pagination from '@components/products/Pagination';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import { adminService } from '@services/adminService';
import { cn } from '@utils/cn';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDateTime, formatPrice } from '@utils/formatters';
import { orderStatusLabel } from '@utils/orders';
import { paymentMethod } from '@utils/paymentMethods';
import ProductImage from '@components/products/ProductImage';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...Object.values(ORDER_STATUSES).map((value) => ({ value, label: humanise(value) })),
];

// ---------- page ------------------------------------------------------

const AdminOrdersPage = () => {
  usePageTitle('Orders · Admin · PCCraft');
  const { filters, set, setPage, clear, isFiltered, params } = useTableFilters();
  const [detailOrder, setDetailOrder] = useState(null);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'orders', params],
    queryFn: () => adminService.listOrders(params),
    placeholderData: keepPreviousData,
  });
  const results = data?.results ?? [];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-heading text-2xl font-bold text-text-primary">
          Orders
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Every order on the platform
          {data ? ` · ${data.pagination.total_items.toLocaleString()} found` : ''}
        </p>
      </header>

      {/* ----- filter bar ----------------------------------------- */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 p-3">
        <SearchField
          value={filters.search}
          onChange={(search) => set({ search })}
          placeholder="Search order number or customer email…"
        />
        <select
          aria-label="Status"
          value={filters.status}
          onChange={(e) => set({ status: e.target.value })}
          className="rounded-md border border-border bg-surface py-1.5 pl-2 pr-7 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <DateField label="From" value={filters.dateFrom} onChange={(dateFrom) => set({ dateFrom })} />
        <DateField label="To" value={filters.dateTo} onChange={(dateTo) => set({ dateTo })} />
        <SortToggle
          oldestFirst={filters.oldestFirst}
          onChange={(oldestFirst) => set({ oldestFirst })}
        />
        {isFiltered && (
          <button
            type="button"
            onClick={clear}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-100"
          >
            <X className="h-3 w-3" /> Clear
          </button>
        )}
      </div>

      {/* ----- table ---------------------------------------------- */}
      <div className="overflow-hidden rounded-xl border border-surface-200 bg-surface shadow-sm">
        {isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : isError ? (
          <ErrorState title="Could not load the orders" onRetry={refetch} />
        ) : results.length === 0 ? (
          <EmptyState
            title={isFiltered ? 'No orders match your filters' : 'No orders yet'}
            className="border-0 bg-transparent py-12"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-surface-200 bg-surface-50 text-left text-xs uppercase tracking-wide text-text-secondary">
                <tr>
                  <th className="px-4 py-2.5">Order</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Items</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Payment</th>
                  <th className="px-4 py-2.5">Placed</th>
                </tr>
              </thead>
              <tbody>
                {results.map((o) => {
                  return (
                    <tr
                      key={o.order_number}
                      onClick={() => setDetailOrder(o.order_number)}
                      className="cursor-pointer border-b border-surface-100 last:border-0 hover:bg-surface-50/60"
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          className="whitespace-nowrap font-mono text-xs text-text-primary hover:text-accent-600 hover:underline"
                        >
                          {o.order_number}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-text-secondary">
                        {o.shipping_address?.full_name}
                      </td>
                      <td className="px-4 py-2.5 text-text-secondary">
                        {o.item_count}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-text-primary">
                        {formatPrice(o.total)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={o.status} label={orderStatusLabel(o)} size="sm" />
                      </td>
                      <td className="px-4 py-2.5 text-text-secondary">
                        {humanise(o.payment_status)}
                      </td>
                      <td className="px-4 py-2.5 text-text-secondary">
                        {formatDateTime(o.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data?.pagination.total_pages > 1 && (
        <Pagination pagination={data.pagination} onPageChange={setPage} />
      )}

      {detailOrder && (
        <OrderDetailModal
          orderNumber={detailOrder}
          onClose={() => setDetailOrder(null)}
        />
      )}
    </div>
  );
};

// ---------- sub-components --------------------------------------------

const OrderDetailModal = ({ orderNumber, onClose }) => {
  const query = useQuery({
    queryKey: ['admin', 'orders', 'detail', orderNumber],
    queryFn: () => adminService.getOrder(orderNumber),
    enabled: Boolean(orderNumber),
    staleTime: 0,
  });

  return (
    <Modal open onClose={onClose} title={`Order ${orderNumber}`} size="xl">
      {query.isLoading ? (
        <div className="flex items-center justify-center py-12 text-text-secondary">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : query.error ? (
        <EmptyState
          title="Could not load order"
          description={
            query.error?.response?.data?.error?.message ||
            'An unexpected error occurred.'
          }
          className="border-0 bg-transparent py-10"
        />
      ) : (
        <OrderDetail order={query.data} />
      )}
    </Modal>
  );
};

const OrderDetail = ({ order }) => {
  if (!order) return null;
  const items = order.items || [];

  return (
    <div className="space-y-5 text-sm">
      <section className="grid gap-3 rounded-lg border border-surface-200 bg-surface-50 p-4 sm:grid-cols-3">
        <Detail label="Status">
          <StatusBadge status={order.status} size="sm" />
        </Detail>
        <Detail label="Payment">
          <StatusBadge status={order.payment_status} size="sm" />
        </Detail>
        <Detail label="Placed">{formatDateTime(order.created_at)}</Detail>
        <Detail label="Order #">
          <span className="font-mono text-xs">{order.order_number}</span>
        </Detail>
        <Detail label="Tracking">
          {order.tracking_number ? (
            <span className="inline-flex items-center gap-1 text-accent-600">
              <Truck className="h-3 w-3" /> {order.tracking_number}
            </span>
          ) : (
            '—'
          )}
        </Detail>
        <Detail label="Payment method">
          {paymentMethod(order).label}
          {order.payment_trx_id && (
            <span className="block font-mono text-xs">{order.payment_trx_id}</span>
          )}
        </Detail>
      </section>

      <section>
        <h3 className="font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary">
          Shipping address
        </h3>
        <div className="mt-2 rounded-lg border border-surface-200 bg-surface-50 p-4 text-sm">
          <AddressBlock address={order.shipping_address} />
        </div>
      </section>

      <section>
        <h3 className="flex items-center gap-1.5 font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary">
          <Package className="h-3.5 w-3.5" /> Items ({items.length})
        </h3>
        <ul className="mt-2 divide-y divide-surface-200 rounded-lg border border-surface-200 bg-surface">
          {items.map((it) => (
            <li key={it.id} className="flex flex-wrap items-start gap-3 p-3">
              <ProductImage
                src={it.primary_image_url}
                className="h-14 w-14 flex-none rounded-md border border-surface-200 object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-text-primary">
                  {it.product_name_snapshot || 'Product'}
                </p>
                {it.vendor_name && (
                  <p className="text-xs text-text-secondary">
                    Sold by {it.vendor_name}
                  </p>
                )}
                <p className="text-xs text-text-secondary">
                  {formatPrice(it.unit_price)} × {it.quantity}
                </p>
                {it.can_return && (
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-700">
                    Returnable ({it.days_to_return_close ?? '?'}d left)
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="font-semibold text-text-primary">
                  {formatPrice(it.line_total)}
                </p>
                <p className="text-xs text-text-secondary">
                  {humanise(it.item_status)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-surface-200 bg-surface-50 p-4">
        <h3 className="font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary">
          Totals
        </h3>
        <dl className="mt-2 grid gap-1.5 text-sm">
          <Row label="Subtotal" value={formatPrice(order.subtotal)} />
          <Row label="Shipping" value={formatPrice(order.shipping_fee)} />
          <Row label="Tax" value={formatPrice(order.tax)} />
          {Number(order.discount) > 0 && (
            <Row
              label="Discount"
              value={`-${formatPrice(order.discount)}`}
              tone="success"
            />
          )}
          <div className="my-1 border-t border-surface-200" />
          <Row label="Total" value={formatPrice(order.total)} bold />
          {Number(order.refunded_amount) > 0 && (
            <Row label="Refunded" value={formatPrice(order.refunded_amount)} />
          )}
        </dl>
      </section>

      {order.notes && (
        <section>
          <h3 className="font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary">
            Customer notes
          </h3>
          <p className="mt-2 whitespace-pre-line rounded-md border border-surface-200 bg-surface-50 p-3 text-sm text-text-primary">
            {order.notes}
          </p>
        </section>
      )}
    </div>
  );
};

const Detail = ({ label, children }) => (
  <div>
    <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
      {label}
    </p>
    <div className="mt-1 text-sm text-text-primary">{children}</div>
  </div>
);

const Row = ({ label, value, bold, tone }) => (
  <div className="flex items-center justify-between">
    <dt className="text-text-secondary">{label}</dt>
    <dd
      className={cn(
        bold ? 'text-base font-bold text-text-primary' : 'text-text-primary',
        tone === 'success' && 'text-emerald-700',
      )}
    >
      {value}
    </dd>
  </div>
);

export default AdminOrdersPage;
