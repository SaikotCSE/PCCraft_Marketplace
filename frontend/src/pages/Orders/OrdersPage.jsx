// OrdersPage — the customer's order history.
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import { FilterTabs, SortToggle } from '@components/common/TableFilters';
import Pagination from '@components/products/Pagination';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import { paths } from '@routes/routePaths';
import { orderService } from '@services/orderService';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDate, formatPrice } from '@utils/formatters';
import { orderStatusLabel } from '@utils/orders';

const TABS = [
  { value: '', label: 'All' },
  { value: ORDER_STATUSES.PENDING_PAYMENT, label: 'New' },
  { value: ORDER_STATUSES.CONFIRMED, label: 'Confirmed' },
  { value: ORDER_STATUSES.PROCESSING, label: 'Processing' },
  { value: ORDER_STATUSES.SHIPPED, label: 'Shipped' },
  { value: ORDER_STATUSES.DELIVERED, label: 'Delivered' },
  { value: ORDER_STATUSES.RETURN_REQUESTED, label: 'Return requested' },
  { value: ORDER_STATUSES.RETURNED, label: 'Returned' },
  { value: ORDER_STATUSES.CANCELLED, label: 'Cancelled' },
];

const OrdersPage = () => {
  usePageTitle('My orders · PCCraft');
  const navigate = useNavigate();
  const { filters, set, setPage, clear, params } = useTableFilters();

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['orders', 'list', params],
    queryFn: () => orderService.listOrders(params),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold text-text-primary">My orders</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Track and review all your past and active orders.
          </p>
        </div>
        <SortToggle
          oldestFirst={filters.oldestFirst}
          onChange={(oldestFirst) => set({ oldestFirst })}
        />
      </div>

      <div className="mb-6">
        <FilterTabs
          label="Order status"
          tabs={TABS}
          value={filters.status}
          onChange={(status) => set({ status })}
        />
      </div>

      {isPending ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" rounded="rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load your orders" onRetry={refetch} />
      ) : data.results.length === 0 ? (
        <EmptyState
          icon={Package}
          title={filters.status ? 'No orders with this status' : 'No orders yet'}
          description={filters.status ? undefined : "Once you place an order it'll show up here."}
          actionLabel={filters.status ? 'Show all orders' : 'Browse products'}
          onAction={filters.status ? clear : () => navigate(paths.products())}
        />
      ) : (
        <>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface shadow-sm sm:hidden">
            {data.results.map((order) => (
              <li key={order.order_number}>
                <Link to={paths.orderDetail(order.order_number)} className="block space-y-2 p-4">
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-semibold text-text-primary">
                      {order.order_number}
                    </span>
                    <StatusBadge status={order.status} label={orderStatusLabel(order)} size="sm" />
                  </span>
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-text-secondary">
                      {formatDate(order.created_at)} · {order.item_count} item
                      {order.item_count === 1 ? '' : 's'}
                    </span>
                    <span className="font-semibold text-text-primary">
                      {formatPrice(order.total)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm sm:block">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.results.map((order) => (
                  <tr
                    key={order.order_number}
                    onClick={() => navigate(paths.orderDetail(order.order_number))}
                    className="cursor-pointer transition hover:bg-surface-50"
                  >
                    <td className="px-4 py-3">
                      <Link
                        to={paths.orderDetail(order.order_number)}
                        onClick={(e) => e.stopPropagation()}
                        className="whitespace-nowrap font-mono text-xs font-semibold text-text-primary hover:text-accent-600 hover:underline"
                      >
                        {order.order_number}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-text-secondary">
                      {formatDate(order.created_at)}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{order.item_count}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-text-primary">
                      {formatPrice(order.total)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={order.status} label={orderStatusLabel(order)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.pagination.total_pages > 1 && (
            <Pagination className="mt-6" pagination={data.pagination} onPageChange={setPage} />
          )}
        </>
      )}
    </section>
  );
};

export default OrdersPage;
