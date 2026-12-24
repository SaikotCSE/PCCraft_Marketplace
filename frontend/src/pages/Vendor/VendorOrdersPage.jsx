// VendorOrdersPage — the order lines this vendor has to fulfil.
//
// One order can hold items of several vendors, so the table has a row per
// item and every item moves on by itself, one step at a time.
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Package, Truck, X } from 'lucide-react';
import toast from 'react-hot-toast';

import ConfirmDialog from '@components/common/ConfirmDialog';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Modal from '@components/common/Modal';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import {
  DateField,
  FilterTabs,
  SearchField,
  SortToggle,
} from '@components/common/TableFilters';
import AddressBlock from '@components/orders/AddressBlock';
import Pagination from '@components/products/Pagination';
import ProductImage from '@components/products/ProductImage';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import { orderService } from '@services/orderService';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDate, formatPrice } from '@utils/formatters';
import { paymentMethod } from '@utils/paymentMethods';

const { CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED } = ORDER_STATUSES;

const TABS = [
  { value: '', label: 'All' },
  { value: CONFIRMED, label: 'To prepare' },
  { value: PROCESSING, label: 'Processing' },
  { value: SHIPPED, label: 'Shipped' },
  { value: DELIVERED, label: 'Delivered' },
  { value: CANCELLED, label: 'Cancelled' },
];

// The only step forward from each status.
const NEXT_STEP = {
  [CONFIRMED]: { status: PROCESSING, label: 'Start processing' },
  [PROCESSING]: { status: SHIPPED, label: 'Mark shipped' },
  [SHIPPED]: { status: DELIVERED, label: 'Mark delivered' },
};

const BUTTON =
  'whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';

/** Cash on delivery that hasn't been received yet. */
const isCashDue = (row) => row.payment_method === 'COD' && row.payment_status === 'PENDING';

const VendorOrdersPage = () => {
  usePageTitle('Vendor orders · PCCraft');
  const queryClient = useQueryClient();
  const { filters, set, setPage, clear, isFiltered, params } = useTableFilters();
  const [openOrder, setOpenOrder] = useState(null); // order number
  const [shipping, setShipping] = useState(null); // row
  const [cancelling, setCancelling] = useState(null); // row

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['vendor-orders', 'list', params],
    queryFn: () => orderService.listVendorOrders(params),
    placeholderData: keepPreviousData,
  });
  const reload = () => queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });

  const move = useMutation({
    mutationFn: ({ row, status, tracking }) =>
      orderService.updateVendorItemStatus(row.id, { status, tracking_number: tracking }),
    onSuccess: (item) => {
      toast.success(
        item.item_status === CANCELLED ? 'Item cancelled.' : `Item is now ${item.item_status.toLowerCase()}.`,
      );
      setShipping(null);
      setCancelling(null);
    },
    onSettled: reload,
  });

  const collect = useMutation({
    mutationFn: (row) => orderService.collectCod(row.id),
    onSuccess: (order) => toast.success(`Cash received for ${order.order_number}.`),
    onSettled: reload,
  });
  const busyId = move.isPending ? move.variables.row.id : collect.isPending ? collect.variables.id : null;

  const advance = (row) => {
    const { status } = NEXT_STEP[row.item_status];
    if (status === SHIPPED) setShipping(row);
    else move.mutate({ row, status });
  };

  const itemProps = (row) => ({
    row,
    busy: busyId === row.id,
    onOpen: () => setOpenOrder(row.order_number),
    onAdvance: () => advance(row),
    onCancel: () => setCancelling(row),
    onCollect: () => collect.mutate(row),
  });

  return (
    <section className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6 lg:px-8">
      <header>
        <h1 className="font-heading text-3xl font-bold text-text-primary">Orders to fulfil</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Move each item on as you pick, pack and ship it.
        </p>
      </header>

      <FilterTabs
        label="Item status"
        tabs={TABS}
        value={filters.status}
        onChange={(status) => set({ status })}
      />
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 p-3">
        <SearchField
          value={filters.search}
          onChange={(search) => set({ search })}
          placeholder="Search order, customer or product…"
        />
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

      {isPending ? (
        <div className="space-y-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" rounded="rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load your orders" onRetry={refetch} />
      ) : data.results.length === 0 ? (
        <EmptyState
          icon={Package}
          title={isFiltered ? 'No items match your filters' : 'No orders yet'}
          description={isFiltered ? undefined : 'Orders for your products show up here.'}
          actionLabel={isFiltered ? 'Clear filters' : undefined}
          onAction={clear}
        />
      ) : (
        <>
          <ul className="space-y-3 lg:hidden">
            {data.results.map((row) => (
              <ItemCard key={row.id} {...itemProps(row)} />
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface shadow-sm lg:block">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.results.map((row) => (
                  <ItemRow key={row.id} {...itemProps(row)} />
                ))}
              </tbody>
            </table>
          </div>
          {data.pagination.total_pages > 1 && (
            <Pagination pagination={data.pagination} onPageChange={setPage} />
          )}
        </>
      )}

      <OrderDialog orderNumber={openOrder} onClose={() => setOpenOrder(null)} />
      <ShipDialog
        row={shipping}
        busy={move.isPending}
        onClose={() => setShipping(null)}
        onShip={(tracking) => move.mutate({ row: shipping, status: SHIPPED, tracking })}
      />
      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        onConfirm={() => move.mutate({ row: cancelling, status: CANCELLED })}
        loading={move.isPending}
        title="Cancel this item?"
        description={`${cancelling?.quantity} × ${cancelling?.product_name}. It goes back into your stock, and the customer is refunded if they paid.`}
        confirmLabel="Cancel item"
        cancelLabel="Keep item"
      />
    </section>
  );
};

const OrderNumber = ({ row, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="whitespace-nowrap font-mono text-xs font-semibold text-accent-600 hover:underline"
  >
    {row.order_number}
  </button>
);

const Payment = ({ row }) => (
  <>
    <StatusBadge
      status={row.payment_status}
      label={isCashDue(row) ? 'To collect' : undefined}
      size="sm"
    />
    <span className="mt-1 block text-xs text-text-secondary">{paymentMethod(row).label}</span>
  </>
);

const ItemStatus = ({ row }) => (
  <>
    <StatusBadge status={row.item_status} size="sm" />
    {row.tracking_number && (
      <span className="mt-1 flex items-center gap-1 text-xs text-text-secondary">
        <Truck className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="break-all">{row.tracking_number}</span>
      </span>
    )}
  </>
);

/** What the vendor can do with the item now; nothing when it is finished. */
const Actions = ({ row, busy, onAdvance, onCancel, onCollect }) => {
  // The API refuses to start before an online payment has arrived.
  const isWaiting =
    row.payment_method !== 'COD' &&
    row.payment_status === 'PENDING' &&
    row.item_status === CONFIRMED;
  const next = isWaiting ? null : NEXT_STEP[row.item_status];

  return (
    <>
      {isWaiting && <span className="text-xs text-text-secondary">Waiting for payment</span>}
      {next && (
        <button
          type="button"
          onClick={onAdvance}
          disabled={busy}
          className={`${BUTTON} border-accent-600 bg-accent-600 text-white hover:bg-accent-700`}
        >
          {next.label}
        </button>
      )}
      {isCashDue(row) && row.item_status === DELIVERED && (
        <button
          type="button"
          onClick={onCollect}
          disabled={busy}
          className={`${BUTTON} inline-flex items-center gap-1 border-emerald-600 bg-surface text-emerald-700 hover:bg-emerald-50`}
        >
          <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
          Cash received
        </button>
      )}
      {row.item_status === CONFIRMED && (
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className={`${BUTTON} border-transparent text-danger-700 hover:bg-red-50`}
        >
          Cancel item
        </button>
      )}
    </>
  );
};

const ItemRow = ({ row, onOpen, ...actions }) => (
  <tr className="align-top">
    <td className="px-4 py-3">
      <OrderNumber row={row} onOpen={onOpen} />
      <span className="mt-1 block text-xs text-text-secondary">{formatDate(row.order_date)}</span>
      <span className="block text-xs text-text-secondary">{row.customer_name}</span>
    </td>
    <td className="px-4 py-3">
      <div className="flex items-start gap-3">
        <ProductImage
          src={row.primary_image_url}
          className="h-12 w-12 shrink-0 rounded-md border border-border object-cover"
        />
        <p className="line-clamp-2 min-w-32 text-sm font-medium text-text-primary">
          {row.product_name}
        </p>
      </div>
    </td>
    <td className="whitespace-nowrap px-4 py-3 text-right">
      <span className="font-semibold text-text-primary">{formatPrice(row.line_total)}</span>
      <span className="block text-xs text-text-secondary">
        {row.quantity} × {formatPrice(row.unit_price)}
      </span>
    </td>
    <td className="whitespace-nowrap px-4 py-3">
      <Payment row={row} />
    </td>
    <td className="px-4 py-3">
      <ItemStatus row={row} />
    </td>
    <td className="px-4 py-3">
      <div className="flex flex-col items-end gap-1.5">
        <Actions row={row} {...actions} />
      </div>
    </td>
  </tr>
);

/** The same item for narrow screens, where the table would hide its buttons. */
const ItemCard = ({ row, onOpen, ...actions }) => (
  <li className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3">
      <div>
        <OrderNumber row={row} onOpen={onOpen} />
        <p className="mt-0.5 text-xs text-text-secondary">
          {formatDate(row.order_date)} · {row.customer_name}
        </p>
      </div>
      <div className="text-right">
        <ItemStatus row={row} />
      </div>
    </div>
    <div className="flex items-start gap-3">
      <ProductImage
        src={row.primary_image_url}
        className="h-14 w-14 shrink-0 rounded-md border border-border object-cover"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-primary">{row.product_name}</p>
        <p className="mt-0.5 text-sm text-text-secondary">
          {row.quantity} × {formatPrice(row.unit_price)} ={' '}
          <span className="font-semibold text-text-primary">{formatPrice(row.line_total)}</span>
        </p>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
      <div>
        <Payment row={row} />
      </div>
      <div className="ml-auto flex flex-row-reverse items-center gap-2">
        <Actions row={row} {...actions} />
      </div>
    </div>
  </li>
);

/** Where to send it, and what else of this store is in the order. */
const OrderDialog = ({ orderNumber, onClose }) => {
  const { data: order, isPending, isError, refetch } = useQuery({
    queryKey: ['vendor-orders', 'detail', orderNumber],
    queryFn: () => orderService.getVendorOrder(orderNumber),
    enabled: Boolean(orderNumber),
  });
  return (
    <Modal
      open={Boolean(orderNumber)}
      onClose={onClose}
      title={`Order ${orderNumber ?? ''}`}
      size="xl"
    >
      {isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : isError ? (
        <ErrorState title="Could not load this order" onRetry={refetch} />
      ) : (
        <div className="space-y-5 text-sm">
          <section>
            <h3 className="font-semibold text-text-primary">Deliver to</h3>
            <AddressBlock address={order.shipping_address} className="mt-1" />
          </section>
          {order.notes && (
            <section>
              <h3 className="font-semibold text-text-primary">Note from the customer</h3>
              <p className="mt-1 whitespace-pre-line text-text-secondary">{order.notes}</p>
            </section>
          )}
          <section>
            <h3 className="font-semibold text-text-primary">Your items</h3>
            <ul className="mt-1 divide-y divide-border rounded-lg border border-border">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {item.quantity} × {item.product_name_snapshot}
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <StatusBadge status={item.item_status} size="sm" />
                    <span className="font-medium">{formatPrice(item.line_total)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-right text-text-secondary">
              Your subtotal{' '}
              <span className="font-semibold text-text-primary">
                {formatPrice(order.vendor_subtotal)}
              </span>
            </p>
          </section>
        </div>
      )}
    </Modal>
  );
};

const ShipDialog = ({ row, busy, onClose, onShip }) => (
  <Modal
    open={Boolean(row)}
    onClose={busy ? undefined : onClose}
    title="Mark as shipped"
    footer={
      <button
        type="submit"
        form="ship-form"
        disabled={busy}
        className="rounded-md bg-accent-600 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-700 disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Mark shipped'}
      </button>
    }
  >
    <form
      id="ship-form"
      onSubmit={(e) => {
        e.preventDefault();
        onShip(new FormData(e.currentTarget).get('tracking').trim());
      }}
    >
      <label className="block text-sm font-medium text-text-primary">
        Tracking number (optional)
        <input
          name="tracking"
          maxLength={120}
          autoComplete="off"
          className="mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
        />
      </label>
      <p className="mt-1 text-xs text-text-secondary">
        The customer sees it with their order. You can&apos;t add it later.
      </p>
    </form>
  </Modal>
);

export default VendorOrdersPage;
