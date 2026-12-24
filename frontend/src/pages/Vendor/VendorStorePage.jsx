// VendorStorePage — the vendor's own view of the store: how it looks to
// shoppers, how the catalogue is doing, and the products by category.
//
// Texts and images of the store are edited under Account settings
// (VendorProfilePage).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Plus,
  Search,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Archive,
  XCircle,
  Grid3x3,
} from 'lucide-react';

import ErrorState from '@/components/common/ErrorState';
import Skeleton from '@/components/common/Skeleton';
import ProductImage from '@/components/products/ProductImage';
import CategoryProductsModal from './components/CategoryProductsModal';
import StoreHero from './components/StoreHero';
import { usePageTitle } from '@/hooks/usePageTitle';
import { vendorService } from '@/services/vendorService';
import { categoryService } from '@/services/categoryService';
import { PRODUCT_STATUS, STOCK_STATUS } from '@/utils/constants';
import { paths } from '@/routes/routePaths';

const STATUS_FILTERS = [
  { value: 'all', label: 'All', icon: Layers },
  { value: PRODUCT_STATUS.ACTIVE, label: 'Active', icon: CheckCircle2 },
  { value: 'off', label: 'Not on sale', icon: Archive },
  { value: 'low', label: 'Low stock', icon: AlertTriangle },
  { value: 'out', label: 'Out of stock', icon: XCircle },
];

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function VendorStorePage() {
  usePageTitle('My store · Vendor · PCCraft');

  return (
    <div className="min-h-full bg-surface-100/60">
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <StoreHero />
        <CatalogWorkspace />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Catalog workspace — KPI strip + toolbar + category tile grid + modals
// ---------------------------------------------------------------------------
function CatalogWorkspace() {
  const productsQuery = useQuery({
    queryKey: ['vendor-products', 'all'],
    queryFn: vendorService.allMyProducts,
  });
  const categoriesQuery = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [openSlug, setOpenSlug] = useState(null);

  const failed = [productsQuery, categoriesQuery].find((query) => query.isError);
  if (failed) return <ErrorState title="Could not load your products" onRetry={failed.refetch} />;

  const products = productsQuery.data ?? [];
  const term = search.trim().toLowerCase();
  const shown = products.filter(
    (product) =>
      matches(product, statusFilter) &&
      `${product.name} ${product.sku}`.toLowerCase().includes(term),
  );
  const isFiltered = term !== '' || statusFilter !== 'all';

  const counted = isFiltered ? shown : products;
  const categories = (categoriesQuery.data ?? [])
    .flatMap((root) => [root, ...(root.children ?? [])])
    .map((category) => ({
      ...category,
      productCount: counted.filter((product) => product.category.slug === category.slug).length,
    }))
    // Those with something in them first; the rest only to add products to.
    .filter((category) => !isFiltered || category.productCount > 0)
    .sort((a, b) => (b.productCount > 0) - (a.productCount > 0));
  const openCategory = categories.find((category) => category.slug === openSlug);
  const loading = productsQuery.isPending || categoriesQuery.isPending;

  return (
    <section className="space-y-5">
      <KpiStrip products={products} loading={loading} />

      <Toolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        filteredCount={shown.length}
        totalCount={products.length}
        loading={loading}
      />

      {loading ? (
        <TilesSkeleton />
      ) : (
        <CategoryTileGrid
          categories={categories}
          isFiltered={isFiltered}
          onOpen={(category) => setOpenSlug(category.slug)}
        />
      )}

      {openCategory && (
        <CategoryProductsModal
          onClose={() => setOpenSlug(null)}
          category={openCategory}
          products={shown.filter((product) => product.category.slug === openSlug)}
        />
      )}
    </section>
  );
}

/** Whether a product belongs under one of the status filters. */
function matches(product, filter) {
  const active = product.status === PRODUCT_STATUS.ACTIVE;
  switch (filter) {
    case PRODUCT_STATUS.ACTIVE:
      return active;
    case 'off':
      return !active;
    case 'low':
      return active && product.stock_status === STOCK_STATUS.LOW_STOCK;
    case 'out':
      return active && product.stock_status === STOCK_STATUS.OUT_OF_STOCK;
    default:
      return true;
  }
}

// ---------------------------------------------------------------------------
// KPI strip
// ---------------------------------------------------------------------------
function KpiStrip({ products, loading }) {
  const count = (filter) => products.filter((product) => matches(product, filter)).length;
  const items = [
    {
      key: 'active',
      label: 'Active',
      value: count(PRODUCT_STATUS.ACTIVE),
      icon: CheckCircle2,
      tone: 'success',
    },
    {
      key: 'off',
      label: 'Not on sale',
      value: count('off'),
      icon: Archive,
      tone: 'neutral',
    },
    {
      key: 'low',
      label: 'Low stock',
      value: count('low'),
      icon: AlertTriangle,
      tone: 'warning',
    },
    {
      key: 'out',
      label: 'Out of stock',
      value: count('out'),
      icon: XCircle,
      tone: 'danger',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
      {items.map((it) => (
        <KpiTile key={it.key} item={it} loading={loading} />
      ))}
    </div>
  );
}

function KpiTile({ item, loading }) {
  const toneClasses = {
    success: 'bg-success/10 text-success-700 group-hover:bg-success/15',
    warning: 'bg-warning/10 text-warning-700 group-hover:bg-warning/15',
    danger: 'bg-danger/10 text-danger-700 group-hover:bg-danger/15',
    neutral: 'bg-surface-100 text-text-secondary group-hover:bg-surface-200',
  };
  const Icon = item.icon;

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-surface-200 bg-white p-4 shadow-sm transition hover:shadow-md">
      <div
        className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${toneClasses[item.tone]}`}
      >
        <Icon className="h-5 w-5" />
      </div>
      <div className="text-xs font-medium uppercase tracking-wide text-text-secondary">
        {item.label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
        {loading ? '—' : item.value}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toolbar — search + status chips + count + global "Add product" CTA
// ---------------------------------------------------------------------------
function Toolbar({
  search,
  onSearchChange,
  statusFilter,
  onStatusChange,
  filteredCount,
  totalCount,
  loading,
}) {
  return (
    <div className="sticky top-0 z-10 -mx-4 border-b border-surface-200 bg-surface-100/80 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-auto sm:shrink-0 sm:grow sm:basis-60">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by name or SKU…"
            className="w-full rounded-xl border border-surface-200 bg-white py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary/80 shadow-sm focus:border-accent-400 focus:outline-none focus:ring-2 focus:ring-accent-300/40"
          />
        </div>

        <div
          role="group"
          aria-label="Filter products by status"
          className="flex flex-wrap items-center gap-1.5"
        >
          {STATUS_FILTERS.map((f) => {
            const Icon = f.icon;
            const active = f.value === statusFilter;
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={active}
                onClick={() => onStatusChange(f.value)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-accent-500 bg-accent-500/10 text-accent-600'
                    : 'border-surface-200 bg-white text-text-secondary hover:border-surface-300 hover:text-text-primary'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs text-text-secondary">
          <span>
            <strong className="font-semibold tabular-nums text-text-primary">
              {loading ? '—' : filteredCount}
            </strong>{' '}
            of{' '}
            <strong className="font-semibold tabular-nums text-text-primary">
              {totalCount}
            </strong>{' '}
            products
          </span>
          <Link
            to={paths.vendorProducts()}
            className="font-medium text-accent-600 hover:underline"
          >
            View as table
          </Link>
          <Link
            to={paths.vendorProductNew()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-600"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add product
          </Link>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category tiles, which open the products in them.
// ---------------------------------------------------------------------------
function CategoryTileGrid({ categories, isFiltered, onOpen }) {
  if (!categories.length) {
    return (
      <div className="rounded-2xl border border-dashed border-surface-300 bg-white p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-500/10 text-accent-600">
          <Grid3x3 className="h-5 w-5" />
        </div>
        <h3 className="font-heading text-base font-semibold text-text-primary">
          {isFiltered ? 'No products match your filters' : 'There are no categories yet'}
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-text-secondary">
          {isFiltered
            ? 'Try another search or status.'
            : 'An admin has to create the first category before you can list products.'}
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-text-secondary">
          Browse by category
        </h2>
        <span className="text-xs text-text-secondary">
          {categories.length}{' '}
          {categories.length === 1 ? 'category' : 'categories'}
        </span>
      </div>
      <ul
        className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
      >
        {categories.map((cat) => (
          <li key={cat.id} className="h-full">
            <CategoryTile category={cat} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function CategoryTile({ category, onOpen }) {
  const { name, icon, image, productCount } = category;
  return (
    <button
      type="button"
      onClick={() => onOpen(category)}
      className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-surface-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-accent-400"
    >
      <div className="aspect-[2/1] w-full overflow-hidden">
        <ProductImage src={image || icon} category={category} />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3
          className="line-clamp-1 text-sm font-semibold text-text-primary"
          title={name}
        >
          {name}
        </h3>
        <p className="text-xs text-text-secondary">
          {productCount === 0
            ? 'No products yet'
            : `${productCount} ${productCount === 1 ? 'product' : 'products'}`}
        </p>
      </div>
    </button>
  );
}

function TilesSkeleton() {
  return (
    <div>
      <div className="mb-3 h-4 w-32">
        <Skeleton className="h-full w-full" />
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="h-full">
            <div className="overflow-hidden rounded-2xl border border-surface-200 bg-white">
              <Skeleton className="aspect-[4/3] w-full" />
              <div className="space-y-1.5 p-3">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
