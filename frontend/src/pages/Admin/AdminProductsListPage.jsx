// AdminProductsListPage — every vendor's products: change a status, archive,
// restore or permanently delete.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Package, RotateCcw, SlidersHorizontal, Star, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Modal from '@components/common/Modal';
import Skeleton from '@components/common/Skeleton';
import StatusBadge, { humanise } from '@components/common/StatusBadge';
import { FilterTabs, SearchField, SortToggle } from '@components/common/TableFilters';
import Pagination from '@components/products/Pagination';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import { paths } from '@routes/routePaths';
import { adminService } from '@services/adminService';
import { cn } from '@utils/cn';
import { PRODUCT_STATUS } from '@utils/constants';
import { formatPrice } from '@utils/formatters';
import ProductImage from '@components/products/ProductImage';

const PAGE_SIZE = 20;
const STATUS_TABS = [
  { value: '', label: 'All' },
  ...['ACTIVE', 'DRAFT', 'PAUSED', 'HIDDEN', 'ARCHIVED'].map((value) => ({
    value,
    label: humanise(value),
  })),
];
const STATUS_CHOICES = [
  { value: PRODUCT_STATUS.ACTIVE, hint: 'On sale' },
  { value: PRODUCT_STATUS.PAUSED, hint: 'Off sale until the vendor resumes it' },
  { value: PRODUCT_STATUS.HIDDEN, hint: 'Off sale until an admin shows it again' },
  { value: PRODUCT_STATUS.DRAFT, hint: 'Back to the vendor as a draft' },
];

const ACTIONS = {
  status: {
    title: 'Change status',
    confirm: 'Save status',
    done: 'Status changed',
    run: (product, body) => adminService.moderateProduct(product.id, body),
  },
  archive: {
    title: 'Archive this product?',
    confirm: 'Archive',
    done: 'Product archived',
    danger: true,
    text: 'It leaves the shop and the vendor’s list. You can restore it later.',
    run: (product, { reason }) => adminService.deleteProduct(product.id, { reason }),
  },
  restore: {
    title: 'Restore this product?',
    confirm: 'Restore',
    done: 'Product restored',
    text: 'It returns to the vendor’s list, and to the shop if it was on sale.',
    run: (product, { reason }) => adminService.restoreProduct(product.slug, { reason }),
  },
  erase: {
    title: 'Delete this product permanently?',
    confirm: 'Delete permanently',
    done: 'Product permanently deleted',
    danger: true,
    needsReason: true,
    text: 'The product and its images are removed from the database; past orders keep its name and price. This cannot be undone. A product with reviews can only be archived.',
    run: (product, { reason }) => adminService.hardDeleteProduct(product.slug, { reason }),
  },
};

const AdminProductsListPage = () => {
  usePageTitle('Products · Admin · PCCraft');
  const { filters, set, params, setPage, clear, isFiltered } = useTableFilters();
  const [dialog, setDialog] = useState(null); // { action, product }

  const query = {
    search: params.search,
    status: params.status,
    ordering: params.ordering ?? '-created_at',
    page: params.page,
    page_size: PAGE_SIZE,
  };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'products', query],
    queryFn: () => adminService.listProducts(query),
    placeholderData: keepPreviousData,
  });
  const products = data?.results ?? [];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-heading text-2xl font-bold text-text-primary">Products</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Everything the vendors list
          {data ? ` · ${data.pagination.total_items.toLocaleString()} found` : ''}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          value={filters.search}
          onChange={(search) => set({ search })}
          placeholder="Search by name, SKU or store…"
        />
        <FilterTabs
          label="Status"
          tabs={STATUS_TABS}
          value={filters.status}
          onChange={(status) => set({ status })}
        />
        <SortToggle
          oldestFirst={filters.oldestFirst}
          onChange={(oldestFirst) => set({ oldestFirst })}
        />
      </div>

      {isPending ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load the products" onRetry={refetch} />
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title={isFiltered ? 'No products match your filters' : 'No products yet'}
          actionLabel={isFiltered ? 'Clear filters' : undefined}
          onAction={clear}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-surface-200 bg-surface shadow-sm">
          <table className="min-w-full divide-y divide-surface-200 text-sm">
            <thead className="bg-surface-50 text-left text-text-secondary">
              <tr>
                {['Product', 'Vendor', 'Brand', 'Price', 'Stock', 'Status', 'Actions'].map(
                  (title) => (
                    <th
                      key={title}
                      className={cn(
                        'px-4 py-2 font-semibold',
                        ['Price', 'Stock', 'Actions'].includes(title) && 'text-right',
                      )}
                    >
                      {title}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100">
              {products.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  onAction={(action) => setDialog({ action, product })}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.pagination.total_pages > 1 && (
        <Pagination pagination={data.pagination} onPageChange={setPage} />
      )}

      {dialog && <ActionDialog {...dialog} onClose={() => setDialog(null)} />}
    </div>
  );
};

const ProductRow = ({ product, onAction }) => {
  const inShop = product.is_active && product.status === PRODUCT_STATUS.ACTIVE;
  const actions = product.is_active
    ? [
        ['status', 'Change status', SlidersHorizontal],
        ['archive', 'Archive', Archive],
      ]
    : [['restore', 'Restore', RotateCcw]];
  return (
    <tr className="hover:bg-surface-50">
      <td className="px-4 py-3">
        <div className="flex min-w-60 items-center gap-3">
          <ProductImage
            src={product.primary_image}
            category={product.category}
            className="h-10 w-10 shrink-0 rounded-md border border-surface-200 object-cover"
          />
          <div className="min-w-0">
            {inShop ? (
              <Link
                to={paths.productDetail(product.slug)}
                className="line-clamp-2 font-medium text-text-primary hover:text-accent-600"
              >
                {product.name}
              </Link>
            ) : (
              <span className="line-clamp-2 font-medium text-text-primary">{product.name}</span>
            )}
            <span className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              SKU {product.sku}
              {product.review_count > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                  {Number(product.average_rating).toFixed(1)} ({product.review_count})
                </span>
              )}
            </span>
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-text-secondary">{product.vendor_name}</td>
      <td className="px-4 py-3 text-text-secondary">{product.brand}</td>
      <td className="px-4 py-3 text-right font-medium text-text-primary">
        {formatPrice(product.effective_price)}
      </td>
      <td className="px-4 py-3 text-right text-text-secondary">{product.stock_quantity}</td>
      <td className="px-4 py-3">
        <StatusBadge status={product.is_active ? product.status : 'ARCHIVED'} />
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-1">
          {[...actions, ['erase', 'Delete permanently', Trash2]].map(([action, label, Icon]) => (
            <button
              key={action}
              type="button"
              onClick={() => onAction(action)}
              title={label}
              aria-label={`${label}: ${product.name}`}
              className={cn(
                'rounded-md border p-1.5',
                ACTIONS[action].danger
                  ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                  : 'border-border bg-surface text-text-secondary hover:bg-surface-100',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </button>
          ))}
        </div>
      </td>
    </tr>
  );
};

const ActionDialog = ({ action, product, onClose }) => {
  const queryClient = useQueryClient();
  const { title, confirm, done, danger, needsReason, text, run } = ACTIONS[action];
  const [status, setStatus] = useState(product.status);
  const [reason, setReason] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      run(product, { reason: reason.trim(), ...(action === 'status' && { status }) }),
    onSuccess: () => {
      toast.success(done);
      queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['product'] });
      onClose();
    },
  });
  const ready =
    !mutation.isPending &&
    (action !== 'status' || status !== product.status) &&
    (!needsReason || reason.trim().length >= 3);

  return (
    <Modal
      open
      onClose={mutation.isPending ? undefined : onClose}
      title={title}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={!ready}
            className={cn(
              'rounded-md px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60',
              danger ? 'bg-danger hover:bg-danger/90' : 'bg-accent-500 hover:bg-accent-600',
            )}
          >
            {mutation.isPending ? 'Working…' : confirm}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-text-secondary">
        <p>
          <span className="font-medium text-text-primary">{product.name}</span>
          {text && <span className="mt-1 block">{text}</span>}
        </p>
        {action === 'status' && (
          <fieldset className="space-y-1.5">
            <legend className="sr-only">New status</legend>
            {STATUS_CHOICES.map(({ value, hint }) => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2',
                  status === value
                    ? 'border-accent-500 bg-accent-500/10'
                    : 'border-border hover:bg-surface-50',
                )}
              >
                <input
                  type="radio"
                  name="status"
                  checked={status === value}
                  onChange={() => setStatus(value)}
                />
                <span className="font-medium text-text-primary">{humanise(value)}</span>
                <span className="text-xs">{hint}</span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wide">
            Reason ({needsReason ? 'required' : 'optional'}, kept in the audit log)
          </span>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={2000}
            className="w-full rounded-md border border-border bg-surface p-2 text-text-primary"
          />
        </label>
      </div>
    </Modal>
  );
};

export default AdminProductsListPage;
