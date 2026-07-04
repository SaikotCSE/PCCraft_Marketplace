// VendorStorePage — "My Store" hub. Module 10.
//
// Single storefront surface for vendors. Five regions, stacked:
//
//   1. Hero header       — banner + overlapping logo + status pill +
//                          4 stat tiles (Rating, Lifetime sales,
//                          Joined, KYC). Mirrors the public-facing
//                          Account settings hero so vendors see the
//                          same identity block in both places.
//   2. KPI strip         — quick read on catalog health
//                          (active / drafts / low stock / out of stock).
//   3. Toolbar           — sticky search + status filters + count +
//                          global "Add product" shortcut.
//   4. Category tile grid — Newegg-style category navigation. Each
//                          tile shows the category icon/cover, the
//                          vendor's product count in that category,
//                          and opens a CategoryProductsModal on tap.
//                          The trailing tile is an "add new category"
//                          CTA that opens the (admin-only) new
//                          product flow — vendors don't create
//                          categories here.
//   5. Modals (mounted via state) — CategoryProductsModal for tile
//                          taps, the (admin-only) "add product"
//                          button for the global CTA.
//
// Storefront settings (description, contact email, return policy,
// low-stock threshold, branding assets) all live on the Account
// settings page — see VendorProfilePage — so the vendor doesn't have
// to update the same fields in two places.
//
// All API calls go through axiosInstance; auth state lives in
// Zustand's useAuthStore.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Store,
  Plus,
  Package,
  Search,
  Layers,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Archive,
  XCircle,
  Clock,
  ShieldCheck,
  Star,
  ShoppingBag,
  Calendar,
  ImageOff,
  Grid3x3,
} from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import Skeleton from '@/components/common/Skeleton';
import CategoryProductsModal from './components/CategoryProductsModal';
import { usePageTitle } from '@/hooks/usePageTitle';
import { vendorService } from '@/services/vendorService';
import { categoryService } from '@/services/categoryService';
import { PRODUCT_STATUS } from '@/utils/constants';
import { paths } from '@/routes/routePaths';

const LOW_STOCK_THRESHOLD = 5;

const STATUS_FILTERS = [
  { value: 'all', label: 'All', icon: Layers },
  { value: PRODUCT_STATUS.ACTIVE, label: 'Active', icon: CheckCircle2 },
  { value: 'draft', label: 'Drafts', icon: Archive },
  { value: 'low', label: 'Low stock', icon: AlertTriangle },
  { value: 'out', label: 'Out of stock', icon: XCircle },
];

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function VendorStorePage() {
  usePageTitle('My store · Vendor · PCCraft');

  const user = useAuthStore((s) => s.user);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);

  // Vendor metadata lives flat on `user` — `/auth/profile/` returns the
  // user + vendor_profile fields merged into a single object, and
  // `useAuthStore.setUser` shallow-merges that onto the in-memory user.
  const meta = user || {};
  const publicHref = meta.store_slug ? paths.vendorPublic(meta.store_slug) : null;

  const status = meta.status || 'PENDING';
  const banner = STATUS_META[status] || STATUS_META.PENDING;
  const joined = useMemo(() => formatDate(meta.created_at), [meta.created_at]);

  useEffect(() => {
    refreshProfile().catch(() => {});
  }, [refreshProfile]);

  return (
    <div className="min-h-full bg-surface-100/60">
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <StoreHero
          meta={meta}
          status={status}
          banner={banner}
          publicHref={publicHref}
          joined={joined}
        />
        <CatalogWorkspace />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero header — mirrors VendorProfilePage.HeroHeader
//
//   • Banner image with a soft dark-to-transparent gradient overlay.
//   • Logo sits on top of the banner, anchored to the bottom-left
//     (centered horizontally on mobile) so it overlaps the seam.
//   • Title row: store name + public slug link, with the KYC status
//     pill on the right.
//   • Quick stats row: Rating, Lifetime sales, Joined, KYC.
// ---------------------------------------------------------------------------
const STATUS_META = {
  PENDING: {
    icon: Clock,
    tone: 'warning',
    pill: 'Under review',
  },
  APPROVED: {
    icon: ShieldCheck,
    tone: 'success',
    pill: 'Verified',
  },
  REJECTED: {
    icon: XCircle,
    tone: 'danger',
    pill: 'Rejected',
  },
  INFO_REQUESTED: {
    icon: AlertTriangle,
    tone: 'warning',
    pill: 'Action needed',
  },
  SUSPENDED: {
    icon: XCircle,
    tone: 'danger',
    pill: 'Suspended',
  },
};

const PILL_CLASSES = {
  warning: 'bg-warning/10 text-warning border-warning/30',
  success: 'bg-success/10 text-success border-success/30',
  danger: 'bg-danger/10 text-danger border-danger/30',
  info: 'bg-info/10 text-info border-info/30',
};

function StoreHero({ meta, status, banner, publicHref, joined }) {
  const StatusPillIcon = banner.icon;
  return (
    <section className="relative overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
      <div className="relative h-40 w-full bg-gradient-to-br from-accent-500/15 via-accent-500/5 to-surface-100 sm:h-48">
        {meta.store_banner ? (
          <img
            src={meta.store_banner}
            alt={`${meta.store_name || 'Store'} banner`}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-black/0 to-black/0" />

        <div className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2 translate-y-1/2 sm:left-7 sm:translate-x-0">
          <div className="flex h-24 w-24 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg ring-1 ring-surface-200 sm:h-28 sm:w-28">
            {meta.store_logo ? (
              <img
                src={meta.store_logo}
                alt={`${meta.store_name || 'Store'} logo`}
                className="h-full w-full object-cover"
              />
            ) : (
              <Store className="h-10 w-10 text-text-secondary" aria-hidden="true" />
            )}
          </div>
        </div>
      </div>

      <div className="px-5 pb-6 pt-2 sm:px-7 sm:pb-7 sm:pl-44 sm:pt-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold text-text-primary sm:text-3xl">
              {meta.store_name || meta.business_name || 'Your store'}
            </h1>
            {publicHref ? (
              <a
                href={publicHref}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-sm text-text-secondary hover:text-accent-500"
              >
                <span className="truncate">/vendors/{meta.store_slug}</span>
                <ExternalLink className="h-3.5 w-3.5 flex-shrink-0" />
              </a>
            ) : (
              <p className="mt-1 text-sm text-text-secondary">Public slug pending</p>
            )}
          </div>

          <span
            className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${PILL_CLASSES[banner.tone]}`}
          >
            <StatusPillIcon className="h-3.5 w-3.5" />
            {banner.pill}
          </span>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            icon={Star}
            label="Rating"
            value={
              <span className="flex items-baseline gap-1">
                {Number(meta.average_rating || 0).toFixed(2)}
                <span className="text-xs font-normal text-text-secondary">
                  ({meta.total_reviews || 0})
                </span>
              </span>
            }
          />
          <StatTile
            icon={ShoppingBag}
            label="Lifetime sales"
            value={`${Number(meta.total_sales || 0).toLocaleString()} units`}
          />
          <StatTile
            icon={Calendar}
            label="Joined"
            value={joined || '—'}
          />
          <StatTile
            icon={ShieldCheck}
            label="KYC"
            value={
              status === 'APPROVED'
                ? 'Verified'
                : status === 'PENDING'
                  ? 'In review'
                  : status
            }
          />
        </dl>
      </div>
    </section>
  );
}

function StatTile({ icon: Icon, label, value }) {
  return (
    <div className="rounded-lg border border-surface-200 bg-surface-50 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold text-text-primary">{value}</dd>
    </div>
  );
}

function formatDate(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-BD', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

// ---------------------------------------------------------------------------
// Catalog workspace — KPI strip + toolbar + category tile grid + modals
// ---------------------------------------------------------------------------
function CatalogWorkspace() {
  const productsQuery = useQuery({
    queryKey: ['vendor-products'],
    queryFn: () => vendorService.myProducts({ page_size: 100 }),
  });
  const categoriesQuery = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });

  const products = useMemo(() => {
    const data = productsQuery.data;
    if (Array.isArray(data?.results)) return data.results;
    if (Array.isArray(data)) return data;
    return [];
  }, [productsQuery.data]);

  // Flatten the (max) 2-level category tree so the grid can show every
  // node, not only root categories.
  const flatCategories = useMemo(
    () => flattenCategories(categoriesQuery.data),
    [categoriesQuery.data],
  );

  // Annotate every category with the vendor's product count, used both
  // by the tile badge and (re-derivable) inside the popup's filter.
  const tileEntries = useMemo(() => {
    const countByCatId = new Map();
    const countByCatSlug = new Map();
    for (const p of products) {
      const pCat = p.category;
      if (!pCat) continue;
      if (typeof pCat === 'string') {
        countByCatSlug.set(pCat, (countByCatSlug.get(pCat) || 0) + 1);
      } else if (typeof pCat === 'object') {
        if (pCat.slug)
          countByCatSlug.set(pCat.slug, (countByCatSlug.get(pCat.slug) || 0) + 1);
        if (pCat.id)
          countByCatId.set(pCat.id, (countByCatId.get(pCat.id) || 0) + 1);
      }
    }
    return flatCategories.map((cat) => ({
      ...cat,
      productCount:
        countByCatId.get(cat.id) || countByCatSlug.get(cat.slug) || 0,
    }));
  }, [flatCategories, products]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const stats = useMemo(() => computeStats(products), [products]);

  const filteredProducts = useMemo(
    () => filterProducts(products, search, statusFilter),
    [products, search, statusFilter],
  );

  const [openCategory, setOpenCategory] = useState(null);

  return (
    <section className="space-y-5">
      <KpiStrip stats={stats} loading={productsQuery.isLoading} />

      <Toolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        filteredCount={filteredProducts.length}
        totalCount={products.length}
        loading={productsQuery.isLoading}
      />

      {productsQuery.isLoading || categoriesQuery.isLoading ? (
        <TilesSkeleton />
      ) : (
        <CategoryTileGrid
          categories={tileEntries}
          onOpen={(cat) => setOpenCategory(cat)}
        />
      )}

      <CategoryProductsModal
        open={Boolean(openCategory)}
        onClose={() => setOpenCategory(null)}
        category={openCategory}
        products={filteredProducts}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------
// KPI strip
// ---------------------------------------------------------------------------
function KpiStrip({ stats, loading }) {
  const items = [
    {
      key: 'active',
      label: 'Active',
      value: stats.active,
      icon: CheckCircle2,
      tone: 'success',
    },
    {
      key: 'drafts',
      label: 'Drafts',
      value: stats.draft,
      icon: Archive,
      tone: 'neutral',
    },
    {
      key: 'low',
      label: 'Low stock',
      value: stats.low,
      icon: AlertTriangle,
      tone: 'warning',
    },
    {
      key: 'out',
      label: 'Out of stock',
      value: stats.out,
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
    success: 'bg-success/10 text-success group-hover:bg-success/15',
    warning: 'bg-warning/10 text-warning group-hover:bg-warning/15',
    danger: 'bg-danger/10 text-danger group-hover:bg-danger/15',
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
  const navigate = useNavigate();

  return (
    <div className="sticky top-0 z-10 -mx-4 border-b border-surface-200 bg-surface-100/80 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search products by name…"
            className="w-full rounded-xl border border-surface-200 bg-white py-2.5 pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary/80 shadow-sm focus:border-accent-400 focus:outline-none focus:ring-2 focus:ring-accent-300/40"
          />
        </div>

        <div
          role="tablist"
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
                role="tab"
                aria-selected={active}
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
          <button
            type="button"
            onClick={() => navigate(paths.vendorProductNew())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-600"
          >
            <Plus className="h-3.5 w-3.5" />
            Add product
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category tile grid — Newegg-style category navigation.
//
// Each tile shows the category icon (preferred) or cover image, the
// name, and a count of this vendor's products in that category.
// Clicking opens the CategoryProductsModal. The last tile is an
// Vendors don't create categories here — admins curate the catalog.
// ---------------------------------------------------------------------------
function CategoryTileGrid({ categories, onOpen }) {
  if (!categories.length) {
    return (
      <div className="rounded-2xl border border-dashed border-surface-300 bg-white p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-500/10 text-accent-600">
          <Grid3x3 className="h-5 w-5" />
        </div>
        <h3 className="font-heading text-base font-semibold text-text-primary">
          Group your products into categories
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-text-secondary">
          Categories are curated by PCCraft admins. Pick one when you
          add a product, or browse the public category list to see what
          is available.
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
        data-testid="category-tile-grid"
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
  const { name, icon, image, slug, productCount } = category;
  const cover = image || icon;
  return (
    <button
      type="button"
      onClick={() => onOpen(category)}
      data-category-slug={slug}
      className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-surface-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-accent-400"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-100">
        {cover ? (
          <img
            src={cover}
            alt={name}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-text-secondary">
            <ImageOff className="h-8 w-8" aria-hidden="true" />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent p-3">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-text-primary shadow-sm">
            <Package className="h-3 w-3" />
            {productCount}{' '}
            {productCount === 1 ? 'product' : 'products'}
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3
          className="line-clamp-1 text-sm font-semibold text-text-primary"
          title={name}
        >
          {name}
        </h3>
        {category.description ? (
          <p className="line-clamp-2 text-xs text-text-secondary">
            {category.description}
          </p>
        ) : (
          <p className="line-clamp-2 text-xs italic text-text-secondary">
            Tap to manage products in this category.
          </p>
        )}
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function computeStats(products) {
  let active = 0;
  let draft = 0;
  let low = 0;
  let out = 0;
  for (const p of products) {
    const status = (p.status || '').toUpperCase();
    const stock = readStock(p);
    if (status === 'ACTIVE') active += 1;
    else draft += 1;
    if (status === 'ACTIVE' && stock === 0) out += 1;
    else if (
      status === 'ACTIVE' &&
      stock > 0 &&
      stock <= LOW_STOCK_THRESHOLD
    )
      low += 1;
  }
  return { active, draft, low, out };
}

// Backend serializes the on-hand count as ``stock_quantity`` (DecimalField
// serialized to a string by DRF). Older payloads may still use
// ``stock``/``inventory``; accept either so we don't render every row as
// "Out of stock" just because of a field-name mismatch.
function readStock(p) {
  const raw = p?.stock_quantity ?? p?.stock ?? p?.inventory ?? 0;
  const n = typeof raw === 'string' ? parseFloat(raw) : Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function filterProducts(products, search, statusFilter) {
  const q = (search || '').trim().toLowerCase();
  return (products || []).filter((p) => {
    const status = (p.status || '').toUpperCase();
    const stock = readStock(p);
    if (statusFilter !== 'all') {
      if (statusFilter === 'low') {
        if (!(status === 'ACTIVE' && stock > 0 && stock <= LOW_STOCK_THRESHOLD))
          return false;
      } else if (statusFilter === 'out') {
        if (!(status === 'ACTIVE' && stock === 0)) return false;
      } else if (statusFilter === 'draft') {
        if (status === 'ACTIVE') return false;
      } else if (statusFilter === PRODUCT_STATUS.ACTIVE) {
        if (status !== 'ACTIVE') return false;
      }
    }
    if (q) {
      const hay = `${p.name || ''} ${p.sku || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// Flatten a (max) 2-level nested category tree into a single ordered
// list. Backend caps nesting at one child level (see Category.save),
// so this collapses parent→child while preserving `display_order`.
function flattenCategories(tree) {
  if (!Array.isArray(tree)) return [];
  const out = [];
  for (const node of tree) {
    if (!node) continue;
    out.push(node);
    if (Array.isArray(node.children)) {
      for (const child of node.children) out.push(child);
    }
  }
  return out;
}
