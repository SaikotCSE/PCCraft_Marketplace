// VendorOrdersPage — Module 4 vendor-side order management.
//
// Per spec §4.x:
//   - Table of order items for vendor's products
//   - Columns: order number, product thumbnail + name, customer, qty,
//              unit price, order date, current status (dropdown to update)
//   - Filter tabs: All / Processing / Shipped / Delivered
//   - Status dropdown: disabled for backward transitions (forward-only)
//
// The vendor sees order ITEMS not orders — one order can contain items
// from many vendors. We render one row per item for clarity and let the
// vendor update each item's status independently.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Banknote,
  Calendar,
  Loader2,
  Package,
  Search,
  Truck,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { useOrderStore } from '@context/useOrderStore';
import { usePageTitle } from '@hooks/usePageTitle';
import EmptyState from '@components/common/EmptyState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import { ORDER_STATUSES } from '@utils/constants';
import { formatDate, formatPrice } from '@utils/formatters';
import { paths } from '@routes/routePaths';

// Compact label map for the payment_method values the vendor sees in
// their flat rows. Mirrors the customer-side label map so the same
// order reads consistently across both views.
const VENDOR_PAYMENT_LABEL = {
  COD: 'Cash on Delivery',
  BKASH: 'bKash',
  NAGAD: 'Nagad',
  CARD: 'Card',
};

const vendorPaymentLabel = (raw) =>
  VENDOR_PAYMENT_LABEL[(raw || 'COD').toUpperCase()] || raw || 'COD';

// Allowed vendor transitions — order matters; index is the rank used to
// disable backward moves in the dropdown.
const VENDOR_STATUS_FLOW = [
  ORDER_STATUSES.CONFIRMED,
  ORDER_STATUSES.PROCESSING,
  ORDER_STATUSES.SHIPPED,
  ORDER_STATUSES.DELIVERED,
];

// Quick filter tabs.
//
// Most tabs filter by item_status (the per-item lifecycle the vendor
// updates). "Out for shipping" is a parent-order state that the platform
// sets, so it maps to the `order_status` query param instead. The shape
// here makes that mapping explicit so future tabs stay consistent.
const TABS = [
  { id: 'ALL', label: 'All', params: {} },
  { id: ORDER_STATUSES.CONFIRMED, label: 'Confirmed', params: { status: ORDER_STATUSES.CONFIRMED } },
  { id: ORDER_STATUSES.PROCESSING, label: 'Processing', params: { status: ORDER_STATUSES.PROCESSING } },
  { id: 'OUT_FOR_SHIPPING', label: 'Out for shipping', params: { order_status: 'OUT_FOR_DELIVERY' } },
  { id: ORDER_STATUSES.SHIPPED, label: 'Shipped', params: { status: ORDER_STATUSES.SHIPPED } },
  { id: ORDER_STATUSES.DELIVERED, label: 'Delivered', params: { status: ORDER_STATUSES.DELIVERED } },
];
const TAB_BY_ID = Object.fromEntries(TABS.map((t) => [t.id, t]));

const VendorOrdersPage = () => {
  usePageTitle('Vendor orders · PCCraft');
  const navigate = useNavigate();

  const vendorOrders = useOrderStore((s) => s.vendorOrders);
  const fetchVendorOrders = useOrderStore((s) => s.fetchVendorOrders);
  const updateItemStatus = useOrderStore((s) => s.updateItemStatus);
  const collectCod = useOrderStore((s) => s.collectCod);
  const isLoading = useOrderStore((s) => s.vendorLoading);

  const [tab, setTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortNewest, setSortNewest] = useState(true);
  const [savingItemId, setSavingItemId] = useState(null);
  const [trackingForItemId, setTrackingForItemId] = useState(null);
  const [trackingDraft, setTrackingDraft] = useState('');
  const [collectingItemId, setCollectingItemId] = useState(null);

  // Debounce free-text search so typing doesn't refetch every keystroke.
  const [appliedSearch, setAppliedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setAppliedSearch(search.trim().toLowerCase()), 250);
    return () => clearTimeout(t);
  }, [search]);

  // The quick tab pushes a server-side filter (item_status or
  // order_status, depending on the tab); the rest (search, date range,
  // sort) is handled client-side.
  const tabParams = TAB_BY_ID[tab]?.params || {};

  useEffect(() => {
    fetchVendorOrders({
      ...tabParams,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
    }).catch(() => {});
    // tabParams intentionally inlined via `tab` to keep deps stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, dateFrom, dateTo, fetchVendorOrders]);

  // Backend returns a *flat* list of item rows (one per OrderItem). Each
  // row already carries the order number, customer name, product snapshot,
  // qty/price, status and tracking — no nested expansion needed.
  const allRows = useMemo(() => vendorOrders || [], [vendorOrders]);

  // Client-side filter (search) + sort.
  const itemRows = useMemo(() => {
    const filtered = !appliedSearch
      ? allRows
      : allRows.filter((row) => {
          const haystacks = [
            row.order_number,
            row.customer_name,
            row.customer_first_name,
            row.product_name_snapshot,
            row.product_slug_snapshot,
          ];
          return haystacks.some(
            (h) => typeof h === 'string' && h.toLowerCase().includes(appliedSearch),
          );
        });
    const ts = (r) => new Date(r.order_date || 0).getTime();
    return [...filtered].sort((a, b) =>
      sortNewest ? ts(b) - ts(a) : ts(a) - ts(b),
    );
  }, [allRows, appliedSearch, sortNewest]);

  const filtersActive = Boolean(tab !== 'ALL' || dateFrom || dateTo || search);
  const clearFilters = () => {
    setTab('ALL');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setSortNewest(true);
  };

  const onChangeStatus = async (itemId, newStatus, trackingNumber = '') => {
    setSavingItemId(itemId);
    try {
      const payload = { status: newStatus };
      if (newStatus === ORDER_STATUSES.SHIPPED && trackingNumber) {
        payload.tracking_number = trackingNumber;
      }
      await updateItemStatus(itemId, payload);
      toast.success(`Item marked as ${newStatus}.`);
      if (newStatus === ORDER_STATUSES.SHIPPED) {
        setTrackingForItemId(null);
        setTrackingDraft('');
      }
    } catch (err) {
      // interceptor surfaces the error
    } finally {
      setSavingItemId(null);
    }
  };

  const onCollectCod = async (row) => {
    setCollectingItemId(row.id);
    try {
      await collectCod(row.id);
      toast.success(
        `Cash received for ${row.order_number}. Order marked as paid.`,
      );
    } catch (err) {
      // interceptor surfaces the error
    } finally {
      setCollectingItemId(null);
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6">
        <h1 className="font-heading text-3xl font-bold text-text-primary">
          Orders to fulfil
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          All order items for products in your store. Update item status as you pick, pack, and ship.
        </p>
      </div>

      {/* Quick filter tabs */}
      <div
        role="tablist"
        aria-label="Quick status filters"
        className="mb-4 flex flex-wrap gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 shadow-sm"
      >
        {TABS.map((t) => {
          const isActive = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                isActive
                  ? 'bg-accent-500 text-white shadow-sm'
                  : 'text-text-secondary hover:bg-surface-100 hover:text-text-primary'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Filter bar */}
      <form
        onSubmit={(e) => e.preventDefault()}
        className="mb-6 flex flex-wrap items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 p-3"
      >
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-secondary" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer, or product…"
            className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
          />
        </div>

        <DateField label="From" value={dateFrom} onChange={setDateFrom} />
        <DateField label="To" value={dateTo} onChange={setDateTo} />

        <button
          type="button"
          onClick={() => setSortNewest((v) => !v)}
          aria-pressed={sortNewest}
          title={sortNewest ? 'Showing newest first' : 'Showing oldest first'}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary hover:bg-surface-100"
        >
          {sortNewest ? (
            <>
              <ArrowDown className="h-3.5 w-3.5" /> Newest first
            </>
          ) : (
            <>
              <ArrowUp className="h-3.5 w-3.5" /> Oldest first
            </>
          )}
        </button>

        {filtersActive && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary hover:bg-surface-100"
          >
            <X className="h-3 w-3" /> Clear
          </button>
        )}

        <span className="ml-auto text-xs text-text-secondary">
          {itemRows.length} of {allRows.length} item{allRows.length === 1 ? '' : 's'}
        </span>
      </form>

      {isLoading ? (
        <div className="space-y-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" rounded="rounded-lg" />
          ))}
        </div>
      ) : itemRows.length === 0 ? (
        <EmptyState
          title="No orders to show"
          description={
            filtersActive
              ? 'No items match your current filters. Try clearing the search or status filters.'
              : tab === 'ALL'
              ? 'When customers order your products, they will appear here.'
              : `You don't have any ${tab.toLowerCase()} orders right now.`
          }
          actionLabel={filtersActive || tab !== 'ALL' ? 'Clear filters' : null}
          onAction={
            filtersActive || tab !== 'ALL' ? clearFilters : undefined
          }
          icon={Package}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3 text-right">Qty × Price</th>
                <th className="px-4 py-3">Ordered</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {itemRows.map((row) => (
                <ItemRow
                  key={row.id}
                  row={row}
                  saving={savingItemId === row.id}
                  trackingOpen={trackingForItemId === row.id}
                  trackingDraft={trackingDraft}
                  onTrackingDraftChange={setTrackingDraft}
                  onOpenTracking={() => {
                    setTrackingForItemId(row.id);
                    setTrackingDraft(row.tracking_number || '');
                  }}
                  onCancelTracking={() => {
                    setTrackingForItemId(null);
                    setTrackingDraft('');
                  }}
                  onChangeStatus={onChangeStatus}
                  onCollectCod={onCollectCod}
                  collecting={collectingItemId === row.id}
                  onViewOrder={() => navigate(paths.orderDetail(row.order_number))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

// ── one item row ─────────────────────────────────────────────────────
const ItemRow = ({
  row,
  saving,
  trackingOpen,
  trackingDraft,
  onTrackingDraftChange,
  onOpenTracking,
  onCancelTracking,
  onChangeStatus,
  onCollectCod,
  collecting,
  onViewOrder,
}) => {
  const currentIdx = VENDOR_STATUS_FLOW.indexOf(row.item_status);

  // Disable any status that is at or below the current status (forward-only).
  const isOptionDisabled = (s) => {
    const idx = VENDOR_STATUS_FLOW.indexOf(s);
    return idx <= currentIdx;
  };

  // Payment state (parent-order level).
  const paymentMethodRaw = (row.payment_method || 'COD').toUpperCase();
  const isCOD = paymentMethodRaw === 'COD';
  const paymentStatus = row.payment_status || 'PENDING';
  const isPaid = paymentStatus === 'PAID';
  const isDelivered = row.item_status === ORDER_STATUSES.DELIVERED;
  const canCollectCOD = isCOD && isDelivered && !isPaid;

  return (
    <tr className="align-top">
      <td className="px-4 py-3 font-mono text-xs font-semibold text-text-primary">
        <button
          type="button"
          onClick={onViewOrder}
          className="hover:text-accent-600 hover:underline"
        >
          {row.order_number}
        </button>
      </td>
      <td className="px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="h-12 w-12 flex-shrink-0 overflow-hidden rounded-md border border-border bg-surface-50">
            {row.primary_image_url ? (
              <img
                src={row.primary_image_url}
                alt={row.product_name_snapshot}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full" />
            )}
          </div>
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-medium text-text-primary">
              {row.product_name_snapshot}
            </p>
            {row.product_slug_snapshot && (
              <p className="mt-0.5 text-[11px] text-text-secondary">/{row.product_slug_snapshot}</p>
            )}
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-text-secondary">
        {(row.customer_name || row.customer_first_name || 'Customer')}
      </td>
      <td className="px-4 py-3 text-right text-sm text-text-primary">
        {row.quantity} × {formatPrice(row.unit_price)}
        <div className="text-[11px] font-medium text-text-secondary">
          = {formatPrice(row.line_total)}
        </div>
      </td>
      <td className="px-4 py-3 text-xs text-text-secondary">
        {formatDate(row.order_date)}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col gap-2">
          <select
            value={row.item_status}
            disabled={saving}
            onChange={(e) => {
              const next = e.target.value;
              if (next === ORDER_STATUSES.SHIPPED) {
                onOpenTracking();
                return;
              }
              onChangeStatus(row.id, next);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-text-primary shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30 disabled:opacity-60"
          >
            {VENDOR_STATUS_FLOW.map((s) => (
              <option key={s} value={s} disabled={isOptionDisabled(s)}>
                {s}
                {isOptionDisabled(s) ? ' (locked)' : ''}
              </option>
            ))}
          </select>

          {trackingOpen && (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={trackingDraft}
                onChange={(e) => onTrackingDraftChange(e.target.value)}
                placeholder="Tracking #"
                className="w-32 rounded-md border border-border bg-surface px-2 py-1 text-xs shadow-sm focus:border-accent-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onChangeStatus(row.id, ORDER_STATUSES.SHIPPED, trackingDraft)}
                disabled={saving || !trackingDraft.trim()}
                className="rounded-md bg-accent-500 px-2 py-1 text-xs font-semibold text-white hover:bg-accent-600 disabled:opacity-60"
              >
                Save
              </button>
              <button
                type="button"
                onClick={onCancelTracking}
                disabled={saving}
                className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-text-secondary"
              >
                ×
              </button>
            </div>
          )}

          {!trackingOpen && row.tracking_number && (
            <span className="inline-flex items-center gap-1 text-[11px] text-text-secondary">
              <Truck className="h-3 w-3" />
              {row.tracking_number}
            </span>
          )}

          <StatusBadge status={row.item_status} size="sm" />

          {/* Payment summary + Collect COD action */}
          <div className="mt-2 flex items-center gap-1.5 text-[11px]">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold uppercase tracking-wide ${
                isPaid
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
              }`}
              title={`Payment via ${vendorPaymentLabel(paymentMethodRaw)}${isPaid && row.paid_at ? ` on ${formatDate(row.paid_at)}` : ''}`}
            >
              {isPaid ? 'Paid' : isCOD ? 'To collect' : 'Pending'} · {vendorPaymentLabel(paymentMethodRaw)}
            </span>
          </div>

          {canCollectCOD && (
            <button
              type="button"
              onClick={() => onCollectCod(row)}
              disabled={collecting || saving}
              className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-emerald-500 bg-surface px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
            >
              {collecting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Banknote className="h-3 w-3" />
              )}
              {collecting ? 'Recording…' : 'Collect COD'}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

// ── tiny date input used in the filter bar ─────────────────────────
const DateField = ({ label, value, onChange }) => (
  <label className="flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-text-secondary">
    <Calendar className="h-3.5 w-3.5" />
    <span>{label}</span>
    <input
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="border-0 bg-transparent p-0 text-xs text-text-primary focus:outline-none focus:ring-0"
    />
  </label>
);

export default VendorOrdersPage;