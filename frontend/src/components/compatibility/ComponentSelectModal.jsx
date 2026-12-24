// ComponentSelectModal.jsx — product picker for one PC Builder slot.
//
// Spec §2.10 frontend sub-spec lines 3031-3040:
//   * Header: "Select [category]" + close button
//   * Search bar (300ms debounce) — calls
//     `GET /api/v1/compatibility/products/{slot}/?search=...`
//     (no build params by default; the compat filter is opt-in)
//   * Product list: image 48×48, name, brand, short description, price, stock
//   * Compatibility verdict is shown only in the CompatibilityReport
//     panel beneath the builder — never inline in this list, so users
//     can review every candidate before committing to a pick.
//   * Paginated scroll (20 per page, load-more button)
//   * Click product → fill slot → close modal → trigger re-check
//   * Footer toggle: "Filter to compatible [category]" — opt in to the
//     server-side compatibility filter; off by default so the user can
//     pick any candidate first and review the full report afterwards.

import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';

import Modal from '@components/common/Modal';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import ProductImage from '@components/products/ProductImage';
import StockBadge from '@components/products/StockBadge';
import { useDebounce } from '@hooks/useDebounce';
import { compatibilityService } from '@services/compatibilityService';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { PAGINATION_DEFAULTS } from '@utils/constants';

const ProductRow = ({ product, onPick, isSelected }) => {
  const spec = product.short_description;
  const price = product.effective_price;
  const brandName = product.brand?.name;
  const inStock = product.stock_status !== 'OUT_OF_STOCK';

  return (
    <button
      type="button"
      onClick={() => onPick(product)}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg border border-transparent bg-surface-50 p-3 text-left transition',
        'hover:border-accent-500 hover:bg-surface-100',
        'focus:outline-none focus:ring-2 focus:ring-accent-500',
        isSelected && 'border-accent-500 bg-surface-100',
        !inStock && 'opacity-60',
      )}
    >
      <ProductImage
        src={product.primary_image}
        category={product.category}
        className="h-12 w-12 shrink-0 rounded-md object-cover"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {brandName && (
            <span className="truncate text-xs font-medium uppercase tracking-wide text-text-secondary">
              {brandName}
            </span>
          )}
        </div>
        <div className="mt-0.5 line-clamp-1 font-heading text-sm font-semibold text-text-primary">
          {product.name}
        </div>
        {spec && (
          <div className="mt-0.5 line-clamp-1 text-xs text-text-secondary">
            {spec}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {price !== null && price !== undefined && (
          <span className="font-heading text-sm font-bold text-accent-500">
            {formatPrice(price)}
          </span>
        )}
        <StockBadge
          stock_status={product.stock_status}
          stock_quantity={product.stock_quantity}
        />
      </div>
    </button>
  );
};

/**
 * @param {object} props
 * @param {object|null} props.slot   The slot to fill, from `SLOTS`.
 * @param {object} props.parts       The build so far: `{ slotKey: product }`.
 * @param {(slot: object, product: object) => void} props.onPick
 */
const ComponentSelectModal = ({ open, onClose, slot, parts, onPick }) => {
  const [search, setSearch] = useState('');
  const [onlyFitting, setOnlyFitting] = useState(false);
  const debouncedSearch = useDebounce(search.trim(), 300);

  useEffect(() => {
    setSearch('');
    setOnlyFitting(false);
  }, [open, slot?.key]);

  // The part being replaced must not limit what can replace it.
  const others = Object.fromEntries(
    Object.entries(parts)
      .filter(([key]) => key !== slot?.key)
      .map(([key, part]) => [key, part.id]),
  );
  const selection = onlyFitting ? others : {};

  const {
    data,
    error,
    isPending,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['builder-parts', slot?.key, debouncedSearch, selection],
    queryFn: ({ pageParam }) =>
      compatibilityService.compatibleFor(slot.key, {
        slots: selection,
        search: debouncedSearch,
        page: pageParam,
        pageSize: PAGINATION_DEFAULTS.PAGE_SIZE,
      }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) =>
      pagination.has_next ? pagination.page + 1 : undefined,
    enabled: open && Boolean(slot),
  });
  const products = data?.pages.flatMap((page) => page.results) ?? [];
  const total = data?.pages[0].pagination.total_items ?? 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={slot ? `Select ${slot.label}` : ''}
      size="xl"
      contentClassName="p-0"
    >
      <div className="flex flex-col">
        {/* ---- search bar ---- */}
        <div className="border-b border-surface-200 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${slot?.label || 'products'}…`}
              className={cn(
                'w-full rounded-md border border-surface-200 bg-white py-2 pl-9 pr-9 text-sm text-text-primary',
                'placeholder:text-text-secondary focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500',
              )}
              autoFocus
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* ---- product list ---- */}
        <div className="max-h-[55vh] overflow-y-auto p-4">
          {error ? (
            <ErrorState
              title="Could not load products"
              description={error.response?.data?.error?.message || 'Please try again.'}
              onRetry={refetch}
            />
          ) : isPending ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 animate-pulse rounded-lg bg-surface-100"
                />
              ))}
            </div>
          ) : products.length === 0 ? (
            <EmptyState
              title={`No ${slot?.label?.toLowerCase() || 'products'} found`}
              description={
                debouncedSearch
                  ? `No results for "${debouncedSearch}".`
                  : onlyFitting
                    ? 'Nothing on sale fits the parts you chose. Show all to see every product.'
                    : 'No vendor sells one at the moment.'
              }
            />
          ) : (
            <div className="space-y-2">
              {products.map((p) => (
                <ProductRow
                  key={p.id}
                  product={p}
                  onPick={(product) => onPick(slot, product)}
                  isSelected={parts[slot.key]?.id === p.id}
                />
              ))}
            </div>
          )}
        </div>

        {/* ---- footer ---- */}
        <div className="flex items-center justify-between gap-3 border-t border-surface-200 bg-surface-50 px-4 py-3">
          <div className="text-xs text-text-secondary">
            {total > 0 && (
              <>
                Showing {products.length} of {total}
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setOnlyFitting((on) => !on)}
              aria-pressed={onlyFitting}
              className={cn(
                'text-xs font-semibold transition',
                onlyFitting
                  ? 'text-accent-600 underline'
                  : 'text-text-secondary hover:text-accent-500',
              )}
              title="Turn this on to hide products that don't fit your current build"
            >
              {onlyFitting
                ? 'Showing only parts that fit · Show all'
                : 'Show only parts that fit my build'}
            </button>
            {hasNextPage && (
              <button
                type="button"
                onClick={() => fetchNextPage()}
                disabled={isFetchingNextPage}
                className="rounded-md bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-accent-600 disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default ComponentSelectModal;