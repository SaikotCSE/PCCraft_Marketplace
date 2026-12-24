// ProductBrowser — products with filters, sorting and paging: the shop, the
// search results and the page of a store.
import { useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LayoutGrid, List, SlidersHorizontal, X } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Modal from '@components/common/Modal';
import CompareTray from '@components/products/CompareTray';
import Pagination from '@components/products/Pagination';
import ProductFilters from '@components/products/ProductFilters';
import ProductGrid from '@components/products/ProductGrid';
import { useLocalStorage } from '@hooks/useLocalStorage';
import { useShopFilters } from '@hooks/useShopFilters';
import { brandService } from '@services/brandService';
import { categoryService } from '@services/categoryService';
import { productService } from '@services/productService';
import { categoryPath as pathTo } from '@utils/categories';
import { cn } from '@utils/cn';
import { PRODUCT_SORTS, STORAGE_KEYS } from '@utils/constants';
import { filterChips } from '@utils/shopFilters';

const LAYOUTS = [
  { value: 'grid', label: 'Grid', icon: LayoutGrid },
  { value: 'list', label: 'List', icon: List },
];

// With fewer products there is nothing to turn, whatever the page size.
const SMALLEST_PAGE = 12;

const plural = (count) => `${count.toLocaleString()} product${count === 1 ? '' : 's'}`;

/**
 * @param {object} props
 * @param {(params: URLSearchParams) => Promise<{ results: object[], pagination: object,
 *   corrected?: string }>} [props.fetchPage]
 * @param {string} [props.name]   sets this list's cache apart from the others
 * @param {object} [props.fixed]  filters that aren't up to the shopper, e.g.
 *   `{ vendor: 7 }`; keep the same object while they stay the same
 * @param {object[]} [props.sorts]
 * @param {(state: { corrected?: string, categoryPath: object[] }) =>
 *   React.ReactNode} [props.header]
 * @param {React.ReactNode} [props.empty]  shown when there is nothing at all,
 *   whatever the filters
 * @param {(state: { categoryPath: object[] }) => React.ReactNode} [props.footer]
 */
const ProductBrowser = ({
  fetchPage = productService.list,
  name = 'products',
  fixed,
  sorts = PRODUCT_SORTS,
  header,
  empty,
  footer,
}) => {
  const { query, params, paging, canFit, update, clear } = useShopFilters({ sorts, fixed });
  const [layout, setLayout] = useLocalStorage(STORAGE_KEYS.SHOP_LAYOUT, 'grid');
  const [sheetOpen, setSheetOpen] = useState(false);
  const listRef = useRef(null);

  const listParams = new URLSearchParams([...params, ...Object.entries(paging)]);
  const list = useQuery({
    queryKey: ['products', name, String(listParams)],
    queryFn: () => fetchPage(listParams),
    placeholderData: keepPreviousData,
  });
  const { results, pagination, corrected } = list.data ?? {};

  const facetParams = new URLSearchParams(params);
  if (corrected) facetParams.set('search', corrected);
  const { data: facets } = useQuery({
    queryKey: ['products', 'facets', String(facetParams)],
    queryFn: () => productService.facets(facetParams),
    placeholderData: keepPreviousData,
    // The list says what is wrong with the filters, if something is.
    enabled: !list.isError,
  });
  const { data: tree } = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });
  const { data: brands } = useQuery({
    queryKey: ['brands-list'],
    queryFn: () => brandService.list(),
  });

  const categoryPath = useMemo(() => pathTo(tree, query.get('category')), [tree, query]);
  const chips = filterChips(query, {
    category: categoryPath.at(-1),
    brands: Object.fromEntries((brands ?? []).map((brand) => [brand.slug, brand.name])),
  });
  const total = pagination?.total_items;

  /** Another list starts at its top, unless that is in view already. */
  const showTop = () => {
    if (listRef.current?.getBoundingClientRect().top < 0) listRef.current.scrollIntoView();
  };
  const change = (changes) => {
    update(changes);
    showTop();
  };
  const clearFilters = () => {
    clear();
    showTop();
  };

  const filters = (
    <ProductFilters
      query={query}
      update={change}
      facets={facets}
      tree={tree ?? []}
      categoryPath={categoryPath}
      canFit={canFit}
    />
  );
  const isRefused = list.error?.response?.status === 400;

  if (empty && total === 0 && chips.length === 0) {
    return (
      <>
        {header?.({ corrected, categoryPath })}
        {empty}
      </>
    );
  }
  return (
    <>
      {header?.({ corrected, categoryPath })}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside
          aria-label="Filters"
          className="hidden max-h-[calc(100dvh-8rem)] self-start overflow-y-auto rounded-xl border border-border bg-surface p-5 lg:sticky lg:top-28 lg:block"
        >
          <h2 className="sr-only">Filters</h2>
          {filters}
        </aside>

        <section
          ref={listRef}
          aria-label="Products"
          aria-busy={list.isFetching}
          className="flex min-w-0 scroll-mt-28 flex-col gap-4"
        >
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2 sm:gap-3 sm:px-4 sm:py-3">
            <p
              role="status"
              className="order-last w-full px-2 pb-1 text-sm text-text-secondary sm:order-none sm:mr-auto sm:w-auto sm:p-0"
            >
              {total === undefined ? 'Loading…' : plural(total)}
            </p>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text-primary lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Filters
              {chips.length > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent-500 px-1 text-xs text-white">
                  {chips.length}
                </span>
              )}
            </button>
            <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-text-secondary sm:flex-none">
              <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">Sort by</span>
              <select
                value={paging.ordering}
                onChange={(event) => change({ ordering: event.target.value })}
                className="w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-accent-500 focus:outline-none"
              >
                {sorts.map((sort) => (
                  <option key={sort.value} value={sort.value}>
                    {sort.label}
                  </option>
                ))}
              </select>
            </label>
            <div role="group" aria-label="Layout" className="flex rounded-lg border border-border p-0.5">
              {LAYOUTS.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLayout(value)}
                  aria-label={label}
                  aria-pressed={layout === value}
                  className={cn(
                    'rounded-md p-1.5 transition-colors',
                    layout === value
                      ? 'bg-accent-500 text-white'
                      : 'text-text-secondary hover:text-accent-600',
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>

          {chips.length > 0 && (
            <ul className="flex flex-wrap items-center gap-2" aria-label="Chosen filters">
              {chips.map(({ label, changes }) => (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => change(changes)}
                    aria-label={`Remove filter ${label}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-accent-200 bg-accent-50 px-3 py-1 text-xs font-medium text-accent-700 transition-colors hover:border-danger hover:bg-danger/5 hover:text-danger-700"
                  >
                    {label}
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="px-1 py-1 text-xs font-medium text-text-secondary underline underline-offset-2 hover:text-danger-700"
                >
                  Clear all
                </button>
              </li>
            </ul>
          )}

          <h2 className="sr-only">Results</h2>
          {list.isError ? (
            <ErrorState
              title={isRefused ? 'These filters don’t work' : 'Could not load the products'}
              description={
                isRefused
                  ? 'The address may be from an older link. Start again without filters.'
                  : 'Check your connection and try again.'
              }
              retryLabel={isRefused ? 'Clear the filters' : undefined}
              onRetry={isRefused ? clearFilters : list.refetch}
            />
          ) : total === 0 && chips.length > 0 ? (
            <EmptyState
              title="Nothing matches all of these filters"
              description="Take one of them out, or start again."
              actionLabel="Clear all filters"
              onAction={clearFilters}
            />
          ) : (
            <div className={cn('transition-opacity', list.isPlaceholderData && 'opacity-60')}>
              <ProductGrid isLoading={list.isPending} products={results} layout={layout} />
            </div>
          )}

          {total > SMALLEST_PAGE && (
            <Pagination
              pagination={pagination}
              onPageChange={(page) => change({ page })}
              onPageSizeChange={(page_size) => change({ page_size })}
            />
          )}
          {footer?.({ categoryPath })}
        </section>
      </div>
      <CompareTray />

      <Modal
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filters"
        size="sheet"
        footer={
          <>
            {chips.length > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text-primary"
              >
                Clear all
              </button>
            )}
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="flex-1 rounded-lg bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-600"
            >
              {total === undefined ? 'Show products' : `Show ${plural(total)}`}
            </button>
          </>
        }
      >
        {filters}
      </Modal>
    </>
  );
};

export default ProductBrowser;
