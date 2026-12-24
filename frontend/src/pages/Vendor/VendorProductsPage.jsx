// VendorProductsPage — the vendor's products as a table.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Package, Pause, Pencil, Play, Plus, Star, Trash2 } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge, { humanise } from '@components/common/StatusBadge';
import { FilterTabs, SearchField } from '@components/common/TableFilters';
import Pagination from '@components/products/Pagination';
import PriceDisplay from '@components/products/PriceDisplay';
import ProductImage from '@components/products/ProductImage';
import StockBadge from '@components/products/StockBadge';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import {
  canToggleSale,
  isOnSale,
  useVendorProductActions,
} from '@hooks/useVendorProductActions';
import { paths } from '@routes/routePaths';
import { vendorService } from '@services/vendorService';

import DeleteProductDialog from './components/DeleteProductDialog';

const PAGE_SIZE = 20;
const STATUS_TABS = [
  { value: '', label: 'All' },
  ...['ACTIVE', 'DRAFT', 'PAUSED', 'HIDDEN'].map((value) => ({ value, label: humanise(value) })),
];
const ICON_BUTTON = 'rounded-md border border-border p-1.5 text-text-secondary disabled:opacity-50';

const VendorProductsPage = () => {
  usePageTitle('My products · PCCraft');
  const navigate = useNavigate();
  const { filters, set, params, setPage, clear, isFiltered } = useTableFilters();
  const { toggleSale, remove } = useVendorProductActions();
  const [deleting, setDeleting] = useState(null);

  const query = {
    search: params.search,
    status: params.status,
    page: params.page,
    page_size: PAGE_SIZE,
  };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['vendor-products', query],
    queryFn: () => vendorService.myProducts(query),
    placeholderData: keepPreviousData,
  });
  const products = data?.results ?? [];
  const add = () => navigate(paths.vendorProductNew());

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">My products</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Edit, restock, pause or add products
            {data ? ` · ${data.pagination.total_items} found` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center gap-2 rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-600"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Add product
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          value={filters.search}
          onChange={(search) => set({ search })}
          placeholder="Search by name or SKU…"
        />
        <FilterTabs
          label="Status"
          tabs={STATUS_TABS}
          value={filters.status}
          onChange={(status) => set({ status })}
        />
      </div>

      {isPending ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load your products" onRetry={refetch} />
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title={isFiltered ? 'No products match your filters' : 'No products yet'}
          description={isFiltered ? undefined : 'Add your first product to start selling.'}
          actionLabel={isFiltered ? 'Clear filters' : 'Add product'}
          onAction={isFiltered ? clear : add}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-100 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.map((product) => (
                <tr key={product.id} className="hover:bg-surface-50">
                  <td className="px-4 py-3">
                    <div className="flex min-w-60 items-center gap-3">
                      <ProductImage
                        src={product.primary_image}
                        category={product.category}
                        className="h-12 w-12 shrink-0 rounded-md border border-border object-cover"
                      />
                      <div className="min-w-0">
                        <Link
                          to={paths.vendorProductEdit(product.slug)}
                          className="line-clamp-2 font-semibold text-text-primary hover:text-accent-500"
                        >
                          {product.name}
                        </Link>
                        <p className="flex items-center gap-2 text-xs text-text-secondary">
                          {product.sku}
                          {product.is_featured && (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                              <Star className="h-3 w-3 fill-current" aria-hidden="true" /> Featured
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-text-secondary">{product.category.name}</td>
                  <td className="px-4 py-3">
                    <PriceDisplay product={product} size="sm" />
                  </td>
                  <td className="px-4 py-3">
                    <StockBadge product={product} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={product.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {canToggleSale(product) && (
                        <button
                          type="button"
                          onClick={() => toggleSale.mutate(product)}
                          disabled={toggleSale.isPending}
                          title={isOnSale(product) ? 'Pause: take off sale' : 'Put on sale'}
                          aria-label={`${isOnSale(product) ? 'Pause' : 'Put on sale'}: ${product.name}`}
                          className={`${ICON_BUTTON} hover:border-accent-300 hover:text-accent-500`}
                        >
                          {isOnSale(product) ? (
                            <Pause className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Play className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      <Link
                        to={paths.vendorProductEdit(product.slug)}
                        title="Edit"
                        aria-label={`Edit ${product.name}`}
                        className={`${ICON_BUTTON} hover:border-accent-300 hover:text-accent-500`}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => setDeleting(product)}
                        title="Delete"
                        aria-label={`Delete ${product.name}`}
                        className={`${ICON_BUTTON} hover:border-danger hover:text-danger-700`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.pagination.total_pages > 1 && (
        <Pagination pagination={data.pagination} onPageChange={setPage} />
      )}

      <DeleteProductDialog
        product={deleting}
        remove={remove}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
};

export default VendorProductsPage;
