// AdminBrandsListPage — Module 9 admin brands management.
//
// Spec:
//   • Card grid (replaces the legacy table view) with logo-first layout.
//   • Each card shows the logo, brand name, slug, status (active/inactive),
//     "featured" star, product count and quick actions (edit, archive /
//     restore, delete).
//   • Top bar: search field + status filter chips + view-density toggle +
//     "New brand" CTA.
//   • Create / Edit runs inside a slide-over Modal so admins never leave
//     the grid context. The legacy /admin/brands/new|/:slug/edit routes
//     remain for the deep-link full-page form.
//   • Soft-delete (archive) — backend refuses when products still exist.
//     Restore re-activates the row.
//   • Pagination uses meta.pagination.{next,previous} (envelope shape).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Edit3,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  MoreVertical,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Tags,
  Trash2,
  UploadCloud,
  X,
  XCircle,
  LayoutGrid,
  AlignLeft,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import EmptyState from '@components/common/EmptyState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import Modal from '@components/common/Modal';
import { adminService } from '@services/adminService';
import { paths } from '@/routes/routePaths';
import { cn } from '@/utils/cn';
import { mediaUrl } from '@/utils/mediaUrl';

const PAGE_SIZE = 24;

// Empty form for create/edit modal.
const EMPTY_FORM = {
  name: '',
  slug: '',
  description: '',
  website: '',
  is_featured: false,
  is_active: true,
  display_order: 0,
  logo: null, // can be a string (existing url) or a File picked from FileUpload
  banner: null,
};

const STATUS_FILTERS = [
  { value: '', label: 'All', icon: Tags },
  { value: 'active', label: 'Active', icon: Sparkles },
  { value: 'inactive', label: 'Inactive', icon: Tags },
];

// Map UI-side status filter to the tri-state backend param
// (matches BrandAdminService.list_brands: 'true' | 'false' | '').
const STATUS_TO_API = {
  active: 'true',
  inactive: 'false',
};

const AdminBrandsListPage = () => {
  usePageTitle('Brands · Admin · PCCraft');
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [statusFilter, setStatusFilter] = useState(
    params.get('is_active') === 'true'
      ? 'active'
      : params.get('is_active') === 'false'
      ? 'inactive'
      : '',
  );
  const [density, setDensity] = useState('grid'); // 'grid' | 'list'
  const [confirmDelete, setConfirmDelete] = useState(null);
  // Permanent-delete confirmation. Brand can only be hard-deleted when
  // it's already archived (`is_active === false`).
  const [confirmHardDelete, setConfirmHardDelete] = useState(null);
  const [editing, setEditing] = useState(null); // null | {mode:'new'|'edit', slug?}
  const [openMenuFor, setOpenMenuFor] = useState(null);
  const queryClient = useQueryClient();

  const filters = useMemo(
    () => ({
      q: q.trim() || undefined,
      is_active: STATUS_TO_API[statusFilter] || undefined,
      ordering: params.get('ordering') || 'display_order',
      page: Number(params.get('page') || 1),
      page_size: PAGE_SIZE,
    }),
    [q, statusFilter, params],
  );

  const query = useQuery({
    queryKey: ['admin', 'brands', filters],
    queryFn: () => adminService.listBrandsPage(filters),
    keepPreviousData: true,
  });

  // Mirror admin mutations into the public storefront cache so a
  // newly-created/archived/restored brand shows up (or disappears) on
  // /brands, the search sidebar, the home strip, and the navbar mega-
  // menu on next mount. The 'brands-list' key is shared by all public
  // consumers; the 'brand-detail' prefix covers any single-brand
  // storefront pages that read individual brand state.
  const invalidatePublicBrandCaches = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['brands-list'] });
    queryClient.invalidateQueries({ queryKey: ['brand-detail'] });
  }, [queryClient]);

  const restoreMutation = useMutation({
    mutationFn: (slug) => adminService.restoreBrand(slug),
    onSuccess: () => {
      toast.success('Brand restored');
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      invalidatePublicBrandCaches();
    },
    onError: (err) =>
      toast.error(err?.response?.data?.error?.message || 'Restore failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: (slug) => adminService.deleteBrand(slug),
    onSuccess: () => {
      toast.success('Brand archived');
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      invalidatePublicBrandCaches();
      setConfirmDelete(null);
    },
    onError: (err) => {
      const message =
        err?.response?.data?.error?.message || 'Archive failed';
      toast.error(message);
      setConfirmDelete(null);
    },
  });

  // Permanent delete — only acts on brands already archived. The
  // service layer enforces that gate too; we just surface a friendly
  // error if the user somehow opens the dialog on a still-active
  // brand (e.g. via stale state).
  const hardDeleteMutation = useMutation({
    mutationFn: (slug) => adminService.hardDeleteBrand(slug),
    onSuccess: () => {
      toast.success('Brand permanently deleted');
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      invalidatePublicBrandCaches();
      setConfirmHardDelete(null);
    },
    onError: (err) => {
      const message =
        err?.response?.data?.error?.message || 'Permanent delete failed';
      toast.error(message);
      setConfirmHardDelete(null);
    },
  });

  const items = Array.isArray(query.data?.data) ? query.data.data : [];
  const pagination = query.data?.meta?.pagination ?? null;

  const applyUrl = useCallback(
    (patch) => {
      const next = new URLSearchParams(params);
      Object.entries(patch).forEach(([k, v]) => {
        if (v === undefined || v === null || v === '') next.delete(k);
        else next.set(k, v);
      });
      next.delete('page');
      setParams(next);
    },
    [params, setParams],
  );

  const onSearch = (e) => {
    e.preventDefault();
    applyUrl({ q: q.trim() });
  };

  const onPage = (nextPage) => {
    if (!pagination) return;
    const u = new URLSearchParams(params);
    u.set('page', String(nextPage));
    setParams(u);
  };

  // Featured-first quick-action — flips the flag without opening the form.
  const featuredMutation = useMutation({
    mutationFn: ({ slug, is_featured }) =>
      adminService.updateBrand(slug, { is_featured }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      invalidatePublicBrandCaches();
    },
    onError: (err) =>
      toast.error(err?.response?.data?.error?.message || 'Update failed'),
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary">
            Brands
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage manufacturer brands shown across the storefront. Logos appear
            in product cards, filters and on every brand page.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={paths.brands()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-text-secondary hover:bg-surface-100"
            title="Open the public Brands directory in a new tab"
          >
            <Globe className="h-4 w-4" /> View directory
          </Link>
          <button
            type="button"
            onClick={() => setEditing({ mode: 'new' })}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600"
          >
            <Plus className="h-4 w-4" /> New brand
          </button>
        </div>
      </header>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={onSearch} className="flex flex-1 items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-secondary" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name or slug…"
              className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
            />
          </div>
          <button
            type="submit"
            className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:bg-surface-100"
          >
            Search
          </button>
        </form>

        {/* Status filter chips */}
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
          {STATUS_FILTERS.map((opt) => (
            <button
              key={opt.value || 'all'}
              type="button"
              onClick={() => {
                setStatusFilter(opt.value);
                if (opt.value) {
                  applyUrl({ is_active: STATUS_TO_API[opt.value] });
                } else {
                  applyUrl({ is_active: '' });
                }
              }}
              className={cn(
                'flex items-center gap-1 rounded px-3 py-1 font-medium transition-colors',
                statusFilter === opt.value
                  ? 'bg-accent-500 text-white shadow-sm'
                  : 'text-text-secondary hover:bg-surface-100',
              )}
            >
              <opt.icon className="h-3.5 w-3.5" />
              {opt.label}
            </button>
          ))}
        </div>

        {/* View density toggle */}
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
          <button
            type="button"
            aria-label="Grid view"
            aria-pressed={density === 'grid'}
            onClick={() => setDensity('grid')}
            className={cn(
              'flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors',
              density === 'grid'
                ? 'bg-accent-500 text-white shadow-sm'
                : 'text-text-secondary hover:bg-surface-100',
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Grid
          </button>
          <button
            type="button"
            aria-label="Compact view"
            aria-pressed={density === 'list'}
            onClick={() => setDensity('list')}
            className={cn(
              'flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors',
              density === 'list'
                ? 'bg-accent-500 text-white shadow-sm'
                : 'text-text-secondary hover:bg-surface-100',
            )}
          >
            <AlignLeft className="h-3.5 w-3.5" /> Compact
          </button>
        </div>
      </div>

      {/* Grid */}
      {query.isLoading ? (
        <BrandGridSkeleton count={8} density={density} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Tags}
          title={q ? 'No brands match your search' : 'No brands yet'}
          description={
            q
              ? 'Try clearing the search box or removing filters.'
              : 'Create your first brand to start labelling products.'
          }
          actionLabel={q ? undefined : 'Create your first brand'}
          onAction={q ? undefined : () => setEditing({ mode: 'new' })}
        />
      ) : density === 'grid' ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((b) => (
            <BrandCard
              key={b.id || b.slug}
              brand={b}
              onEdit={() => setEditing({ mode: 'edit', slug: b.slug })}
              onDelete={() => setConfirmDelete(b)}
              onHardDelete={() => setConfirmHardDelete({ slug: b.slug })}
              onRestore={() => restoreMutation.mutate(b.slug)}
              onToggleFeatured={(next) =>
                featuredMutation.mutate({ slug: b.slug, is_featured: next })
              }
              restoring={restoreMutation.isPending}
              hardDeleting={hardDeleteMutation.isPending}
              menuOpen={openMenuFor === b.slug}
              onToggleMenu={() =>
                setOpenMenuFor(openMenuFor === b.slug ? null : b.slug)
              }
            />
          ))}
        </ul>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((b) => (
            <BrandRow
              key={b.id || b.slug}
              brand={b}
              onEdit={() => setEditing({ mode: 'edit', slug: b.slug })}
              onDelete={() => setConfirmDelete(b)}
              onHardDelete={() => setConfirmHardDelete({ slug: b.slug })}
              onRestore={() => restoreMutation.mutate(b.slug)}
              onToggleFeatured={(next) =>
                featuredMutation.mutate({ slug: b.slug, is_featured: next })
              }
              restoring={restoreMutation.isPending}
            />
          ))}
        </ul>
      )}

      {/* Pagination */}
      {pagination &&
        (pagination.total_pages > 1 || pagination.next || pagination.previous) && (
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>
              Page {pagination.page} of {pagination.total_pages} ·{' '}
              {pagination.total_items} brand
              {pagination.total_items === 1 ? '' : 's'}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!pagination.has_previous}
                onClick={() => onPage(Math.max(1, pagination.page - 1))}
                className={cn(
                  'rounded-md border px-2.5 py-1',
                  pagination.has_previous
                    ? 'border-border bg-surface hover:bg-surface-50'
                    : 'cursor-not-allowed border-surface-200 bg-surface-50 opacity-60',
                )}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!pagination.has_next}
                onClick={() => onPage(pagination.page + 1)}
                className={cn(
                  'rounded-md border px-2.5 py-1',
                  pagination.has_next
                    ? 'border-border bg-surface hover:bg-surface-50'
                    : 'cursor-not-allowed border-surface-200 bg-surface-50 opacity-60',
                )}
              >
                Next
              </button>
            </div>
          </div>
        )}

      {/* Confirm archive */}
      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        size="sm"
        title="Archive brand?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => deleteMutation.mutate(confirmDelete?.slug)}
              disabled={deleteMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-md bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger/90 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              {deleteMutation.isPending ? 'Archiving…' : 'Archive brand'}
            </button>
          </>
        }
      >
        <div className="flex gap-3 text-sm">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
            <Trash2 className="h-5 w-5" />
          </div>
          <div className="space-y-1 text-text-secondary">
            <p>
              <span className="font-medium text-text-primary">
                {confirmDelete?.name}
              </span>{' '}
              will be hidden from the storefront. You can restore it later
              from this list.
            </p>
            {confirmDelete?.product_count > 0 && (
              <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                This brand is in use by {confirmDelete?.product_count} product
                {confirmDelete?.product_count === 1 ? '' : 's'} — the archive
                request will be rejected by the server. Re-assign those
                products first.
              </p>
            )}
          </div>
        </div>
      </Modal>

      {/* Confirm permanent delete */}
      <Modal
        open={Boolean(confirmHardDelete)}
        onClose={() => setConfirmHardDelete(null)}
        size="sm"
        title="Delete brand permanently?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmHardDelete(null)}
              className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                hardDeleteMutation.mutate(confirmHardDelete?.slug)
              }
              disabled={hardDeleteMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-md bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger/90 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              {hardDeleteMutation.isPending
                ? 'Deleting…'
                : 'Delete permanently'}
            </button>
          </>
        }
      >
        <div className="flex gap-3 text-sm">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
            <Trash2 className="h-5 w-5" />
          </div>
          <div className="space-y-1 text-text-secondary">
            <p>
              <span className="font-medium text-text-primary">
                {confirmHardDelete?.slug}
              </span>{' '}
              will be <span className="font-semibold text-danger">removed from
              the database</span> along with its logo and banner files. This
              cannot be undone. Archive the brand first if you only want to
              hide it from the storefront.
            </p>
            <p className="rounded bg-rose-50 px-2 py-1 text-xs text-rose-800">
              Only archived brands can be deleted permanently.
            </p>
          </div>
        </div>
      </Modal>

      {/* Edit / Create modal */}
      <BrandFormModal
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
          invalidatePublicBrandCaches();
        }}
        onArchive={(slug) => {
          deleteMutation.mutate(slug, {
            onSuccess: () => setEditing(null),
          });
        }}
        onRestore={(slug) => {
          restoreMutation.mutate(slug, {
            onSuccess: () => setEditing(null),
          });
        }}
        onHardDelete={(slug) => setConfirmHardDelete({ slug })}
        hardDeleting={hardDeleteMutation.isPending}
        archiving={deleteMutation.isPending}
        restoring={restoreMutation.isPending}
      />
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// BrandLogoTile — multi-source logo renderer with graceful degradation.
// Mirrors the public BrandsPage chain (uploaded logo → Google S2 favicon
// from the brand's website → bundled SVG in /public/brands/<slug>.svg)
// and finally an initials tile so the admin grid never renders broken
// image icons even for seed brands that never had a logo uploaded.
// ─────────────────────────────────────────────────────────────────────────────
const ADMIN_LOGO_PALETTE = [
  { bg: '#EEF2FF', fg: '#4338CA' },
  { bg: '#F1F5F9', fg: '#0F172A' },
  { bg: '#FEF3C7', fg: '#92400E' },
  { bg: '#FFE4E6', fg: '#9F1239' },
  { bg: '#D1FAE5', fg: '#065F46' },
  { bg: '#EDE9FE', fg: '#5B21B6' },
  { bg: '#CFFAFE', fg: '#155E75' },
  { bg: '#FFEDD5', fg: '#9A3412' },
];

const adminPaletteFor = (name = '') => {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return ADMIN_LOGO_PALETTE[h % ADMIN_LOGO_PALETTE.length];
};

const adminInitials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase() || '?';

const hostnameFromWebsite = (website) => {
  if (!website) return null;
  try {
    const url = website.startsWith('http') ? website : `https://${website}`;
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

const BrandLogoTile = ({ brand, size = 'md' }) => {
  // Square tile that keeps transparent PNGs/SVGs crisp. Previously the
  // border-4 + bg-surface shadow-sm on a 16×16 box ate 25% of the inner
  // area on every side, which left asymmetric brand marks (Corsair's
  // sail, NZXT's wordmark) looking clipped. The tile now uses a thin
  // border inside the box, no outer border, and ``object-contain``
  // with an explicit min size so SVGs that ship without intrinsic
  // width/height attributes still render at full size.
  const wrap =
    size === 'sm'
      ? 'h-10 w-10'
      : 'h-16 w-16 rounded-xl shadow-sm ring-1 ring-surface-200 bg-white';
  const img = 'h-full w-full object-contain p-1.5';
  const host = hostnameFromWebsite(brand.website);
  const sources = [
    brand.logo ? mediaUrl(brand.logo) : null,
    host ? `https://www.google.com/s2/favicons?domain=${host}&sz=128` : null,
    brand.slug ? `/brands/${brand.slug}.svg` : null,
  ].filter(Boolean);
  const [idx, setIdx] = useState(0);
  const url = sources[idx] || null;
  const palette = adminPaletteFor(brand.name || '');
  if (url) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl ${wrap}`}
      >
        <img
          src={url}
          alt={`${brand.name || 'Brand'} logo`}
          loading="lazy"
          className={img}
          style={{ minWidth: '75%', minHeight: '75%' }}
          onError={() => {
            if (idx < sources.length - 1) setIdx(idx + 1);
          }}
        />
      </div>
    );
  }
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-xl font-heading font-semibold ${wrap}`}
      style={{ backgroundColor: palette.bg, color: palette.fg }}
      aria-hidden="true"
    >
      {adminInitials(brand.name)}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// BrandCard — the primary tile in the grid view.
// ─────────────────────────────────────────────────────────────────────────────
const BrandCard = ({
  brand,
  onEdit,
  onDelete,
  onRestore,
  onHardDelete,
  onToggleFeatured,
  restoring,
  hardDeleting,
  menuOpen,
  onToggleMenu,
}) => {
  const inactive = brand.is_active === false;
  return (
    <li
      className={cn(
        'group relative overflow-hidden rounded-2xl border bg-surface shadow-sm transition hover:shadow-md',
        inactive
          ? 'border-surface-200 opacity-75'
          : 'border-surface-200 hover:border-accent-300',
      )}
    >
      {/* Banner / logo backdrop */}
      <div className="relative h-24 w-full bg-gradient-to-br from-surface-100 via-surface-50 to-surface-200">
        {brand.banner_url && (
          <img
            src={brand.banner_url}
            alt=""
            className="h-full w-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent" />
        {/* Featured star (top-right) */}
        <button
          type="button"
          onClick={() => onToggleFeatured(!brand.is_featured)}
          aria-label={
            brand.is_featured ? 'Unmark as featured' : 'Mark as featured'
          }
          className={cn(
            'absolute right-2 top-2 rounded-full p-1.5 shadow transition',
            brand.is_featured
              ? 'bg-amber-400 text-white'
              : 'bg-white/90 text-text-secondary hover:bg-amber-100 hover:text-amber-600',
          )}
        >
          <Star
            className={cn(
              'h-4 w-4',
              brand.is_featured && 'fill-current',
            )}
          />
        </button>
        {/* Status pill (top-left) */}
        <div className="absolute left-2 top-2">
          {inactive ? (
            <StatusBadge status="INACTIVE" size="sm" />
          ) : (
            <StatusBadge status="ACTIVE" size="sm" />
          )}
        </div>
      </div>

      {/* Logo + body */}
      <div className="px-4 pb-4">
        <div className="-mt-8 mb-3 flex items-end justify-between">
          <BrandLogoTile brand={brand} size="md" />
        </div>

        <div className="space-y-0.5">
          <Link
            to={paths.adminBrandEdit(brand.slug)}
            className="block truncate font-heading text-base font-semibold text-text-primary hover:text-accent-600"
            title={brand.name}
          >
            {brand.name}
          </Link>
          <p className="truncate text-xs text-text-secondary" title={`/${brand.slug}`}>
            /{brand.slug}
          </p>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-md bg-surface-50 px-2 py-1.5">
            <dt className="text-text-secondary">Products</dt>
            <dd className="font-semibold text-text-primary">
              {brand.product_count ?? '—'}
            </dd>
          </div>
          <div className="rounded-md bg-surface-50 px-2 py-1.5">
            <dt className="text-text-secondary">Display order</dt>
            <dd className="font-semibold text-text-primary">
              {brand.display_order ?? 0}
            </dd>
          </div>
        </dl>

        {brand.website && (
          <a
            href={brand.website}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-xs text-accent-600 hover:text-accent-700"
          >
            <Globe className="h-3 w-3" />
            <span className="truncate">{brand.website.replace(/^https?:\/\//, '')}</span>
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        )}

        {/* Action row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-surface-100 pt-3">
          {inactive ? (
            <button
              type="button"
              onClick={onRestore}
              disabled={restoring}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore
            </button>
          ) : (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:bg-surface-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit
            </button>
          )}
          {inactive && onHardDelete && (
            <button
              type="button"
              onClick={onHardDelete}
              disabled={hardDeleting}
              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
              title="Delete permanently"
            >
              <XCircle className="h-3.5 w-3.5" />
              Delete
            </button>
          )}
          <Link
            to={`${paths.products()}?brand=${encodeURIComponent(brand.slug)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-border bg-surface p-1 text-text-secondary hover:bg-surface-50"
            aria-label={`View ${brand.name} products on storefront`}
            title="View products on storefront"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          <div className="relative">
            <button
              type="button"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={onToggleMenu}
              className="rounded-md border border-border bg-surface p-1 text-text-secondary hover:bg-surface-50"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 z-10 mt-1 w-44 rounded-md border border-surface-200 bg-surface py-1 text-left shadow-lg"
                onMouseLeave={onToggleMenu}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleMenu();
                    onEdit();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-surface-50"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit details
                </button>
                {inactive ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleMenu();
                      onRestore();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-surface-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleMenu();
                      onDelete();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Archive
                  </button>
                )}
                {inactive && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleMenu();
                      onHardDelete?.();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete permanently
                  </button>
                )}
                <hr className="my-1 border-surface-200" />
                <Link
                  to={paths.adminBrandEdit(brand.slug)}
                  onClick={onToggleMenu}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-surface-50"
                >
                  <Package className="h-3.5 w-3.5" /> Open full editor
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </li>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// BrandRow — the compact (list-density) tile.
// ─────────────────────────────────────────────────────────────────────────────
const BrandRow = ({
  brand,
  onEdit,
  onDelete,
  onRestore,
  onHardDelete,
  onToggleFeatured,
  restoring,
  hardDeleting,
}) => {
  const inactive = brand.is_active === false;
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-xl border bg-surface p-3 shadow-sm transition hover:shadow-md',
        inactive
          ? 'border-surface-200 opacity-75'
          : 'border-surface-200 hover:border-accent-300',
      )}
    >
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-surface-200 bg-surface-50">
        {brand.logo ? (
          <img
            src={mediaUrl(brand.logo)}
            alt=""
            className="h-full w-full rounded-lg object-contain"
          />
        ) : (
          <Tags className="h-5 w-5 text-text-secondary" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold text-text-primary">
            {brand.name}
          </p>
          {inactive ? (
            <StatusBadge status="INACTIVE" size="sm" />
          ) : (
            <StatusBadge status="ACTIVE" size="sm" />
          )}
          {brand.is_featured && (
            <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-700">
              <Star className="h-3 w-3 fill-current" /> Featured
            </span>
          )}
        </div>
        <p className="truncate text-xs text-text-secondary">
          /{brand.slug} · {brand.product_count ?? 0} product
          {brand.product_count === 1 ? '' : 's'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onToggleFeatured(!brand.is_featured)}
        className={cn(
          'rounded-md p-1.5',
          brand.is_featured
            ? 'text-amber-500 hover:bg-amber-50'
            : 'text-text-secondary hover:bg-surface-50',
        )}
        aria-label="Toggle featured"
      >
        <Star
          className={cn('h-4 w-4', brand.is_featured && 'fill-current')}
        />
      </button>
      {inactive ? (
        <button
          type="button"
          onClick={onRestore}
          disabled={restoring}
          className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
        >
          Restore
        </button>
      ) : (
        <button
          type="button"
          onClick={onEdit}
          className="rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:bg-surface-50"
        >
          Edit
        </button>
      )}
      {!inactive && (
        <button
          type="button"
          onClick={onDelete}
          className="rounded-md border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
          aria-label="Archive"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
      {inactive && onHardDelete && (
        <button
          type="button"
          onClick={onHardDelete}
          disabled={hardDeleting}
          className="rounded-md border border-rose-300 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          aria-label="Delete permanently"
          title="Delete permanently"
        >
          <XCircle className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// BrandGridSkeleton — list-page loading state.
// ─────────────────────────────────────────────────────────────────────────────
const BrandGridSkeleton = ({ count, density }) => {
  const tiles = Array.from({ length: count });
  if (density === 'list') {
    return (
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {tiles.map((_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-xl border border-surface-200 bg-surface p-3">
            <Skeleton className="h-12 w-12 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-6 w-12" />
            <Skeleton className="h-7 w-12" />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {tiles.map((_, i) => (
        <li key={i} className="overflow-hidden rounded-2xl border border-surface-200 bg-surface">
          <Skeleton className="h-24 w-full rounded-none" />
          <div className="space-y-3 p-4">
            <Skeleton className="h-12 w-12 -mt-8 rounded-xl" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// BrandFormModal — slide-over create / edit dialog.
// Wraps the existing adminService brand endpoints and posts logo + banner
// files using multipart/form-data so the backend's image fields receive
// the file properly.
// ─────────────────────────────────────────────────────────────────────────────
const BrandFormModal = ({
  target,
  onClose,
  onSaved,
  onArchive,
  onRestore,
  onHardDelete,
  archiving,
  restoring,
  hardDeleting,
}) => {
  const isEdit = target?.mode === 'edit';
  const slug = target?.slug;
  const [form, setForm] = useState(EMPTY_FORM);
  const [logoFile, setLogoFile] = useState(null);
  const [bannerFile, setBannerFile] = useState(null);
  const fileInputRef = useRef(null);

  // Open / close lifecycle — reset state on each new target.
  useEffect(() => {
    if (!target) return undefined;
    setForm(EMPTY_FORM);
    setLogoFile(null);
    setBannerFile(null);
  }, [target]);

  const detail = useQuery({
    queryKey: ['admin', 'brand', slug],
    queryFn: () => adminService.getBrand(slug),
    enabled: Boolean(isEdit && slug),
  });

  useEffect(() => {
    if (isEdit && detail.data) {
      const d = detail.data;
      setForm({
        name: d.name || '',
        slug: d.slug || '',
        description: d.description || '',
        website: d.website || '',
        is_featured: Boolean(d.is_featured),
        is_active: d.is_active !== false,
        display_order: d.display_order ?? 0,
        logo: d.logo || null,
        banner: d.banner || null,
      });
    }
  }, [detail.data, isEdit]);

  const saveMutation = useMutation({
    mutationFn: async (payload) => {
      if (isEdit) return adminService.updateBrand(slug, payload);
      return adminService.createBrand(payload);
    },
    onSuccess: () => {
      toast.success(isEdit ? 'Brand updated' : 'Brand created');
      onSaved?.();
    },
    onError: (err) => {
      const message =
        err?.response?.data?.error?.message ||
        'Save failed';
      toast.error(message);
    },
  });

  // Field-level setter that handles checkbox vs text inputs.
  const set = (key) => (e) => {
    const v =
      e?.target?.type === 'checkbox' ? e.target.checked : e?.target?.value ?? e;
    setForm((p) => ({ ...p, [key]: v }));
  };

  const onPickLogo = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setLogoFile(f);
    setForm((p) => ({ ...p, logo: URL.createObjectURL(f) }));
  };
  const onPickBanner = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setBannerFile(f);
    setForm((p) => ({ ...p, banner: URL.createObjectURL(f) }));
  };

  const onSubmit = (e) => {
    e.preventDefault();
    // Build a FormData payload so file fields are sent as multipart.
    const payload = new FormData();
    payload.append('name', form.name || '');
    if (form.slug) payload.append('slug', form.slug);
    if (form.description) payload.append('description', form.description);
    if (form.website) payload.append('website', form.website);
    payload.append('is_featured', String(Boolean(form.is_featured)));
    payload.append('is_active', String(form.is_active !== false));
    payload.append('display_order', String(Number(form.display_order) || 0));
    if (logoFile) payload.append('logo', logoFile);
    if (bannerFile) payload.append('banner', bannerFile);
    saveMutation.mutate(payload);
  };

  if (!target) return null;

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      size="xl"
      title={isEdit ? `Edit · ${form.name || slug}` : 'New brand'}
      hideCloseButton={saveMutation.isPending}
      contentClassName="p-0"
      footer={
        <>
          {isEdit && slug && (
            <div className="mr-auto flex items-center gap-2">
              {detail.data?.is_active === false ? (
                <>
                  <button
                    type="button"
                    onClick={() => onRestore?.(slug)}
                    disabled={restoring || saveMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {restoring ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => onHardDelete?.(slug)}
                    disabled={hardDeleting || saveMutation.isPending}
                    title="Permanently delete this brand"
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {hardDeleting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                    Delete permanently
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onArchive?.(slug)}
                  disabled={archiving || saveMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {archiving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  Archive
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={saveMutation.isPending}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="brand-form"
            disabled={saveMutation.isPending || !form.name.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {saveMutation.isPending
              ? 'Saving…'
              : isEdit
              ? 'Save changes'
              : 'Create brand'}
          </button>
        </>
      }
    >
      {isEdit && detail.isLoading ? (
        <div className="flex items-center justify-center py-12 text-text-secondary">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <form id="brand-form" onSubmit={onSubmit} className="space-y-5">
          {/* Identity */}
          <section className="space-y-3">
            <h3 className="font-heading text-sm font-semibold text-text-primary">
              Identity
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" required>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={set('name')}
                  className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                  maxLength={120}
                />
              </Field>
              <Field label="Slug" hint="Leave blank to auto-generate from name.">
                <input
                  type="text"
                  value={form.slug}
                  onChange={set('slug')}
                  className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                  maxLength={140}
                  placeholder="auto"
                />
              </Field>
            </div>
            <Field label="Description">
              <textarea
                rows={3}
                value={form.description}
                onChange={set('description')}
                className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                placeholder="Brief history, product lines, distinguishing traits…"
              />
            </Field>
            <Field label="Website">
              <input
                type="url"
                value={form.website}
                onChange={set('website')}
                className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                placeholder="https://example.com"
              />
            </Field>
          </section>

          {/* Logo + Banner */}
          <section className="space-y-3">
            <h3 className="font-heading text-sm font-semibold text-text-primary">
              Branding
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Logo" hint="PNG / JPG / WebP, max 2 MB.">
                <div className="flex items-start gap-3">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-surface-300 bg-surface-50">
                    {form.logo ? (
                      <img
                        src={mediaUrl(form.logo)}
                        alt="Logo preview"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <ImagePlus className="h-6 w-6 text-text-secondary" />
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:bg-surface-50"
                    >
                      <UploadCloud className="h-3.5 w-3.5" /> Upload logo
                    </button>
                    {form.logo && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((p) => ({ ...p, logo: null }));
                          setLogoFile(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        <X className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={onPickLogo}
                    />
                  </div>
                </div>
              </Field>

              <Field label="Banner" hint="Optional — PNG / JPG / WebP, max 8 MB.">
                <div className="flex items-start gap-3">
                  <div className="flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-surface-300 bg-surface-50">
                    {form.banner ? (
                      <img
                        src={mediaUrl(form.banner)}
                        alt="Banner preview"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="h-6 w-6 text-text-secondary" />
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const inp = document.createElement('input');
                        inp.type = 'file';
                        inp.accept = 'image/*';
                        inp.onchange = onPickBanner;
                        inp.click();
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:bg-surface-50"
                    >
                      <UploadCloud className="h-3.5 w-3.5" /> Upload banner
                    </button>
                    {form.banner && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((p) => ({ ...p, banner: null }));
                          setBannerFile(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        <X className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </Field>
            </div>
          </section>

          {/* Visibility */}
          <section className="space-y-3">
            <h3 className="font-heading text-sm font-semibold text-text-primary">
              Visibility
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label="Display order"
                hint="Auto-managed. Leave 0 to append at the end of the active list."
              >
                <input
                  type="number"
                  min="0"
                  value={form.display_order}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      display_order: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                />
              </Field>
              <Field label="Featured">
                <Toggle
                  checked={form.is_featured}
                  onChange={set('is_featured')}
                  label={form.is_featured ? 'Featured' : 'Standard'}
                />
              </Field>
              <Field label="Active">
                <Toggle
                  checked={form.is_active}
                  onChange={set('is_active')}
                  label={form.is_active ? 'Active' : 'Inactive'}
                />
              </Field>
            </div>
          </section>
        </form>
      )}
    </Modal>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Small form primitives (kept local to the modal so we don't depend on
// Material-3 input chrome elsewhere in the admin).
// ─────────────────────────────────────────────────────────────────────────────
const Field = ({ label, children, hint, required }) => (
  <label className="block">
    <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-text-secondary">
      {label} {required && <span className="text-red-500">*</span>}
    </span>
    {children}
    {hint && <span className="mt-1 block text-xs text-text-secondary">{hint}</span>}
  </label>
);

const Toggle = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() =>
      onChange({ target: { type: 'checkbox', checked: !checked } })
    }
    className={
      'inline-flex h-7 w-12 items-center rounded-full transition-colors ' +
      (checked ? 'bg-accent-500' : 'bg-surface-300')
    }
  >
    <span
      className={
        'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ' +
        (checked ? 'translate-x-6' : 'translate-x-1')
      }
    />
    <span className="sr-only">{label}</span>
  </button>
);

export default AdminBrandsListPage;
