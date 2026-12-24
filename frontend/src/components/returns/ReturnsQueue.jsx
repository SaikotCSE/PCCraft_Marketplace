// ReturnsQueue — the return requests a vendor or an admin has to handle.
//
// Both see the same table; they differ in where the rows come from and in
// what they may do with a return in each status (`actions`).
import { Fragment, useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import toast from 'react-hot-toast';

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
import Pagination from '@components/products/Pagination';
import { useTableFilters } from '@hooks/useTableFilters';
import { RETURN_REASON_LABELS, RETURN_STATUSES } from '@utils/constants';
import { formatDate, formatDateTime, formatPrice } from '@utils/formatters';

const TABS = [
  { value: '', label: 'All' },
  { value: RETURN_STATUSES.PENDING, label: 'Pending' },
  { value: RETURN_STATUSES.APPROVED, label: 'Approved' },
  { value: RETURN_STATUSES.SHIPPED_BACK, label: 'Shipped back' },
  { value: RETURN_STATUSES.RECEIVED, label: 'Received' },
  { value: RETURN_STATUSES.REFUND_INITIATED, label: 'Refund initiated' },
  { value: RETURN_STATUSES.REFUNDED, label: 'Refunded' },
  { value: RETURN_STATUSES.REJECTED, label: 'Rejected' },
];

/**
 * @param {object} props
 * @param {string} props.queryKey
 * @param {(params: object) => Promise<object>} props.fetchPage
 * @param {{ [status: string]: Array<{
 *   label: string, danger?: boolean, done: string, field: string,
 *   minLength?: number, run: (id: string, text: string) => Promise<object> }> }} props.actions
 *   Each action asks for `field` first; `minLength` makes the text required.
 * @param {boolean} [props.showVendor]
 */
const ReturnsQueue = ({ title, subtitle, queryKey, fetchPage, actions, showVendor = false }) => {
  const queryClient = useQueryClient();
  const { filters, set, setPage, clear, isFiltered, params } = useTableFilters();
  const [expandedId, setExpandedId] = useState(null);
  const [pending, setPending] = useState(null); // { row, action }

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [queryKey, params],
    queryFn: () => fetchPage(params),
    placeholderData: keepPreviousData,
  });

  const act = useMutation({
    mutationFn: ({ row, action, text }) => action.run(row.id, text),
    onSuccess: (_, { action }) => {
      toast.success(action.done);
      setPending(null);
    },
    // Also after a failure: somebody else may have handled it already.
    onSettled: () => queryClient.invalidateQueries({ queryKey: [queryKey] }),
  });

  const columns = ['Return', 'Order', showVendor && 'Vendor', 'Customer', 'Item', 'Status'].filter(
    Boolean,
  );

  return (
    <section className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6 lg:px-8">
      <header>
        <h1 className="font-heading text-3xl font-bold text-text-primary">{title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{subtitle}</p>
      </header>

      <FilterTabs
        label="Return status"
        tabs={TABS}
        value={filters.status}
        onChange={(status) => set({ status })}
      />

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 p-3">
        <SearchField
          value={filters.search}
          onChange={(search) => set({ search })}
          placeholder="Search return, order, customer or product…"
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
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" rounded="rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load the returns" onRetry={refetch} />
      ) : data.results.length === 0 ? (
        <EmptyState
          title={isFiltered ? 'No returns match your filters' : 'No return requests'}
          description={isFiltered ? undefined : 'New requests from customers show up here.'}
          actionLabel={isFiltered ? 'Clear filters' : undefined}
          onAction={clear}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
                <tr>
                  <th className="w-8 px-3 py-3">
                    <span className="sr-only">Details</span>
                  </th>
                  {columns.map((column) => (
                    <th key={column} className="px-4 py-3">
                      {column}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.results.map((row) => {
                  const expanded = expandedId === row.id;
                  const Chevron = expanded ? ChevronDown : ChevronRight;
                  return (
                    <Fragment key={row.id}>
                      <tr className="align-top hover:bg-surface-50">
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : row.id)}
                            aria-expanded={expanded}
                            aria-label={`Details of ${row.return_number}`}
                            className="rounded p-1 text-text-secondary hover:bg-surface-100 hover:text-text-primary"
                          >
                            <Chevron className="h-4 w-4" />
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-text-primary">
                          {row.return_number}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-text-secondary">
                          {row.order_number}
                        </td>
                        {showVendor && (
                          <td className="px-4 py-3 text-text-secondary">{row.vendor_name}</td>
                        )}
                        <td className="px-4 py-3 text-text-secondary">{row.customer_name}</td>
                        <td className="px-4 py-3 text-text-primary">
                          {row.product_name}
                          <span className="block text-xs text-text-secondary">
                            {row.quantity} × {formatPrice(row.unit_price)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={row.status} size="sm" />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-2">
                            {(actions[row.status] ?? []).map((action) => (
                              <button
                                key={action.label}
                                type="button"
                                onClick={() => setPending({ row, action })}
                                className={`whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-semibold ${
                                  action.danger
                                    ? 'border-danger bg-surface text-danger-700 hover:bg-red-50'
                                    : 'border-accent-600 bg-accent-600 text-white hover:bg-accent-700'
                                }`}
                              >
                                {action.label}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-surface-50">
                          <td colSpan={columns.length + 2} className="px-4 py-4">
                            <ReturnDetails row={row} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data.pagination.total_pages > 1 && (
            <Pagination pagination={data.pagination} onPageChange={setPage} />
          )}
        </>
      )}

      <ActionDialog
        pending={pending}
        busy={act.isPending}
        onClose={() => setPending(null)}
        onSubmit={(text) => act.mutate({ ...pending, text })}
      />
    </section>
  );
};

const ReturnDetails = ({ row }) => (
  <div className="grid gap-4 lg:grid-cols-2">
    <div className="space-y-2 text-sm text-text-primary">
      <p className="font-medium">{RETURN_REASON_LABELS[row.reason]}</p>
      <p className="whitespace-pre-line">{row.description}</p>
      <ul className="space-y-1 text-xs text-text-secondary">
        <li>Requested {formatDateTime(row.created_at)}</li>
        {row.tracking_number_return && (
          <li>
            Return tracking <span className="font-mono">{row.tracking_number_return}</span>
          </li>
        )}
        {row.received_at && <li>Received {formatDate(row.received_at)}</li>}
        {row.refunded_at && (
          <li>
            Refunded {formatPrice(row.refund_amount)} on {formatDate(row.refunded_at)}
          </li>
        )}
        {row.rejection_reason && <li>Rejected: {row.rejection_reason}</li>}
        {row.vendor_notes && <li>Vendor&apos;s note: {row.vendor_notes}</li>}
        {row.admin_notes && <li>PCCraft&apos;s note: {row.admin_notes}</li>}
      </ul>
    </div>
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
        Photos ({row.evidence.length})
      </p>
      <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {row.evidence.map((photo) => (
          <li key={photo.id} className="overflow-hidden rounded-md border border-border">
            <a href={photo.image_url} target="_blank" rel="noopener noreferrer">
              <img
                src={photo.image_url}
                alt={photo.caption || 'Photo from the customer'}
                className="h-20 w-full object-cover"
              />
            </a>
          </li>
        ))}
      </ul>
    </div>
  </div>
);

const ActionDialog = ({ pending, busy, onClose, onSubmit }) => {
  const [text, setText] = useState('');
  useEffect(() => setText(''), [pending]);
  const { action, row } = pending ?? {};
  const isReady = text.trim().length >= (action?.minLength ?? 0);

  return (
    <Modal
      open={Boolean(pending)}
      onClose={busy ? undefined : onClose}
      title={action ? `${action.label} · ${row.return_number}` : ''}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-secondary hover:bg-surface-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSubmit(text.trim())}
            disabled={busy || !isReady}
            className={`rounded-md px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
              action?.danger ? 'bg-danger' : 'bg-accent-600 hover:bg-accent-700'
            }`}
          >
            {busy ? 'Working…' : action?.label}
          </button>
        </>
      }
    >
      <label className="block text-sm font-medium text-text-primary">
        {action?.field}
        <textarea
          rows={3}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
        />
      </label>
      {action?.minLength && (
        <p className="mt-1 text-xs text-text-secondary">
          At least {action.minLength} characters.
        </p>
      )}
    </Modal>
  );
};

export default ReturnsQueue;
