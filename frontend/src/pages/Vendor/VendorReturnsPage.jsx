// VendorReturnsPage — Module 5 vendor moderation queue.
//
// Per spec §5 vendors:
//   - See every return request against their products
//   - Approve or reject PENDING returns (with a rejection reason if rejecting)
//   - Mark SHIPPED_BACK returns as RECEIVED once they have the item
//
// All actions go through returnService.{listVendorReturns,reviewReturn,markReceived}.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { returnService } from '@services/returnService';
import { usePageTitle } from '@hooks/usePageTitle';
import EmptyState from '@components/common/EmptyState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import { RETURN_STATUSES } from '@utils/constants';
import { formatDate, formatDateTime } from '@utils/formatters';
import { paths } from '@routes/routePaths';

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: RETURN_STATUSES.PENDING, label: 'Pending' },
  { value: RETURN_STATUSES.APPROVED, label: 'Approved' },
  { value: RETURN_STATUSES.SHIPPED_BACK, label: 'Shipped back' },
  { value: RETURN_STATUSES.RECEIVED, label: 'Received' },
  { value: RETURN_STATUSES.REFUND_INITIATED, label: 'Refund initiated' },
  { value: RETURN_STATUSES.REFUNDED, label: 'Refunded' },
  { value: RETURN_STATUSES.REJECTED, label: 'Rejected' },
];

const REASON_LABELS = {
  DAMAGED: 'Damaged in transit',
  NOT_AS_DESCRIBED: 'Not as described',
  WRONG_ITEM: 'Wrong item received',
  DEFECTIVE: 'Defective / not working',
  MISSING_PARTS: 'Missing parts or accessories',
};

const VendorReturnsPage = () => {
  usePageTitle('Returns · Vendor · PCCraft');

  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortNewest, setSortNewest] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // per-return review state (action + rejection_reason + vendor_notes)
  const [reviewState, setReviewState] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = statusFilter ? { status: statusFilter } : {};
      const result = await returnService.listVendorReturns(params);
      const list = result?.results || result?.data || result || [];
      setReturns(list);
    } catch (err) {
      setError(err?.message || 'Failed to load returns');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  // Debounced free-text search.
  const [appliedSearch, setAppliedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(
      () => setAppliedSearch(search.trim().toLowerCase()),
      250,
    );
    return () => clearTimeout(t);
  }, [search]);

  // Counts follow the *currently fetched* set (i.e. the tab) so the
  // badges stay responsive. Search/date/sort narrow further client-side.
  const counts = useMemo(() => {
    const c = { total: returns.length };
    for (const r of returns) {
      c[r.status] = (c[r.status] || 0) + 1;
    }
    return c;
  }, [returns]);

  const visibleRows = useMemo(() => {
    const inDateRange = (iso) => {
      if (!iso) return true;
      const t = new Date(iso).getTime();
      if (Number.isNaN(t)) return true;
      if (dateFrom && t < new Date(dateFrom).getTime()) return false;
      if (dateTo) {
        // Treat dateTo as inclusive end-of-day.
        const end = new Date(dateTo).getTime() + 24 * 60 * 60 * 1000 - 1;
        if (t > end) return false;
      }
      return true;
    };

    const filtered = returns.filter((r) => {
      if (!inDateRange(r.created_at)) return false;
      if (!appliedSearch) return true;
      const haystacks = [
        r.return_number,
        r.order_number,
        r.order_item?.order?.order_number,
        r.order?.order_number,
        r.customer_name,
        r.customer?.full_name,
        r.product_name_snapshot,
        r.order_item?.product_name_snapshot,
      ];
      return haystacks.some(
        (h) => typeof h === 'string' && h.toLowerCase().includes(appliedSearch),
      );
    });

    const ts = (r) => new Date(r.created_at || 0).getTime();
    return [...filtered].sort((a, b) =>
      sortNewest ? ts(b) - ts(a) : ts(a) - ts(b),
    );
  }, [returns, appliedSearch, dateFrom, dateTo, sortNewest]);

  const filtersActive = Boolean(search || dateFrom || dateTo);
  const clearFilters = () => {
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setSortNewest(true);
  };

  const setReviewFor = (id, patch) =>
    setReviewState((p) => ({ ...p, [id]: { action: 'APPROVED', notes: '', rejection: '', ...(p[id] || {}), ...patch } }));

  const onApprove = async (row) => {
    const r = reviewState[row.id] || {};
    setBusyId(row.id);
    try {
      await returnService.reviewReturn(row.id, {
        action: 'APPROVED',
        vendor_notes: r.notes || '',
      });
      toast.success('Return approved.');
      await load();
    } catch (err) {
      // interceptor handles toast
    } finally {
      setBusyId(null);
    }
  };

  const onReject = async (row) => {
    const r = reviewState[row.id] || {};
    if (!r.rejection || r.rejection.trim().length < 5) {
      toast.error('Rejection reason must be at least 5 characters.');
      return;
    }
    setBusyId(row.id);
    try {
      await returnService.reviewReturn(row.id, {
        action: 'REJECTED',
        rejection_reason: r.rejection.trim(),
        vendor_notes: r.notes || '',
      });
      toast.success('Return rejected.');
      await load();
    } catch (err) {
      // interceptor handles toast
    } finally {
      setBusyId(null);
    }
  };

  const onMarkReceived = async (row) => {
    setBusyId(row.id);
    try {
      await returnService.markReceived(row.id, {});
      toast.success('Marked as received.');
      await load();
    } catch (err) {
      // interceptor handles toast
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold text-text-primary">
            Return requests
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Approve, reject, and process returns for your products.
          </p>
        </div>
      </div>

      {/* Status tabs (counts reflect the fetched page only). */}
      <div className="mb-4 flex flex-wrap gap-2">
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.value;
          const count =
            f.value === '' ? counts.total : counts[f.value] || 0;
          return (
            <button
              key={f.value || 'ALL'}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={
                'rounded-full border px-3 py-1 text-xs font-medium ' +
                (active
                  ? 'border-accent-500 bg-accent-50 text-accent-700'
                  : 'border-border bg-surface text-text-secondary hover:border-accent-500')
              }
            >
              {f.label}
              <span className="ml-1.5 text-text-secondary">{count}</span>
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
            placeholder="Search return #, order #, customer, or product…"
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
          {visibleRows.length} of {returns.length} return{returns.length === 1 ? '' : 's'}
        </span>
      </form>

      {loading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" rounded="rounded-lg" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      ) : visibleRows.length === 0 ? (
        <EmptyState
          title={filtersActive ? 'No returns match your filters' : 'No return requests'}
          description={
            filtersActive
              ? 'Try clearing the search or date range.'
              : "When a customer requests a return for one of your products, it'll show up here."
          }
          actionLabel={filtersActive ? 'Clear filters' : null}
          onAction={filtersActive ? clearFilters : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <tr>
                <th className="w-8 px-3 py-3"></th>
                <th className="px-4 py-3">Return</th>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleRows.map((r) => {
                const expanded = expandedId === r.id;
                const rs = reviewState[r.id] || { action: 'APPROVED', notes: '', rejection: '' };
                const evidence = r.evidence || r.evidence_items || [];
                return (
                  <FragmentRow
                    key={r.id}
                    r={r}
                    expanded={expanded}
                    onToggle={() => setExpandedId(expanded ? null : r.id)}
                    reviewState={rs}
                    setReviewFor={(patch) => setReviewFor(r.id, patch)}
                    onApprove={() => onApprove(r)}
                    onReject={() => onReject(r)}
                    onMarkReceived={() => onMarkReceived(r)}
                    busy={busyId === r.id}
                    evidence={evidence}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

const FragmentRow = ({
  r,
  expanded,
  onToggle,
  reviewState: rs,
  setReviewFor,
  onApprove,
  onReject,
  onMarkReceived,
  busy,
  evidence,
}) => {
  const orderNumber = r.order_number || r.order_item?.order?.order_number || r.order?.order_number;
  const isPending = r.status === RETURN_STATUSES.PENDING;
  const isShipped = r.status === RETURN_STATUSES.SHIPPED_BACK;
  return (
    <>
      <tr className="hover:bg-surface-50">
        <td className="px-3 py-3 align-top">
          <button
            type="button"
            onClick={onToggle}
            className="rounded p-1 text-text-secondary hover:bg-surface-100 hover:text-text-primary"
            aria-label={expanded ? 'Collapse' : 'Expand'}
          >
            {expanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        </td>
        <td className="px-4 py-3 align-top font-mono text-xs font-semibold text-text-primary">
          {r.return_number || r.id}
        </td>
        <td className="px-4 py-3 align-top font-mono text-xs text-text-secondary">
          {orderNumber || '—'}
        </td>
        <td className="px-4 py-3 align-top text-text-secondary">
          {r.customer_name || r.customer?.full_name || '—'}
        </td>
        <td className="px-4 py-3 align-top text-text-primary">
          {r.product_name_snapshot ||
            r.order_item?.product_name_snapshot ||
            '—'}
        </td>
        <td className="px-4 py-3 align-top text-text-secondary">
          {REASON_LABELS[r.reason] || r.reason || '—'}
        </td>
        <td className="px-4 py-3 align-top">
          <StatusBadge status={r.status} size="sm" />
        </td>
        <td className="px-4 py-3 align-top text-right">
          {isPending ? (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onApprove}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-md bg-success px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                Approve
              </button>
              <button
                type="button"
                onClick={onReject}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-md border border-danger bg-surface px-2.5 py-1 text-xs font-semibold text-danger hover:bg-red-50 disabled:opacity-50"
              >
                <X className="h-3 w-3" />
                Reject
              </button>
            </div>
          ) : isShipped ? (
            <button
              type="button"
              onClick={onMarkReceived}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md bg-accent-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-accent-700 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              Mark received
            </button>
          ) : (
            <span className="text-xs text-text-secondary">—</span>
          )}
        </td>
      </tr>

      {expanded && (
        <tr className="bg-surface-50">
          <td colSpan={8} className="px-4 py-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  Description
                </p>
                <p className="mt-1 whitespace-pre-line text-sm text-text-primary">
                  {r.description || '—'}
                </p>
                <p className="mt-3 text-xs text-text-secondary">
                  Submitted {formatDateTime(r.created_at)}
                </p>
                {r.tracking_number_return && (
                  <p className="mt-1 text-xs text-text-secondary">
                    Return tracking:{' '}
                    <span className="font-mono font-semibold text-text-primary">
                      {r.tracking_number_return}
                    </span>
                  </p>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  Evidence ({evidence.length})
                </p>
                {evidence.length === 0 ? (
                  <p className="mt-1 text-xs text-text-secondary">
                    No images uploaded.
                  </p>
                ) : (
                  <ul className="mt-1 grid grid-cols-3 gap-2">
                    {evidence.map((e) => (
                      <li
                        key={e.id || e.image}
                        className="overflow-hidden rounded-md border border-border bg-surface"
                      >
                        <a
                          href={e.image || e.image_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <img
                            src={e.image || e.image_url}
                            alt={e.caption || 'Evidence'}
                            className="h-20 w-full object-cover"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {orderNumber && (
                  <Link
                    to={paths.orderDetail(orderNumber)}
                    className="mt-3 inline-block text-[11px] font-medium text-accent-600 hover:underline"
                  >
                    View order {orderNumber}
                  </Link>
                )}
              </div>

              {isPending && (
                <div className="lg:col-span-2 space-y-3 rounded-md border border-border bg-surface p-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      Rejection reason (required to reject)
                    </label>
                    <textarea
                      rows={2}
                      value={rs.rejection}
                      onChange={(e) => setReviewFor({ rejection: e.target.value })}
                      className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      Vendor notes (optional, internal)
                    </label>
                    <textarea
                      rows={2}
                      value={rs.notes}
                      onChange={(e) => setReviewFor({ notes: e.target.value })}
                      className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
                    />
                  </div>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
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

export default VendorReturnsPage;