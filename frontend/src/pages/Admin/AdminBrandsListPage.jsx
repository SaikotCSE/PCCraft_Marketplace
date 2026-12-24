// AdminBrandsListPage — the brands, as cards or compact rows. Creating and
// editing happens in a dialog here, or on its own page (AdminBrandFormPage).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  AlignLeft,
  ExternalLink,
  Globe,
  LayoutGrid,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Star,
  Tags,
  Trash2,
  XCircle,
} from 'lucide-react';

import ArchiveDialogs from '@components/admin/ArchiveDialogs';
import BrandFields from '@components/admin/BrandFields';
import BrandLogo from '@components/common/BrandLogo';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Modal from '@components/common/Modal';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import { FilterTabs, SearchField } from '@components/common/TableFilters';
import Pagination from '@components/products/Pagination';
import { useArchiveActions } from '@hooks/useArchiveActions';
import { useBrandForm } from '@hooks/useBrandForm';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import { paths } from '@routes/routePaths';
import { adminService } from '@services/adminService';
import { cn } from '@utils/cn';
import { mediaUrl } from '@utils/mediaUrl';

const PAGE_SIZE = 24;
const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Archived' },
];
const VIEWS = [
  { value: 'grid', label: 'Grid', Icon: LayoutGrid },
  { value: 'list', label: 'Compact', Icon: AlignLeft },
];
const BUTTON =
  'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-60';
const PLAIN = 'border-border bg-surface hover:bg-surface-50';

const AdminBrandsListPage = () => {
  usePageTitle('Brands · Admin · PCCraft');
  const { filters, set, params, setPage, clear, isFiltered } = useTableFilters();
  const [view, setView] = useState('grid');
  const [editing, setEditing] = useState(null); // null | { slug? }
  const [confirm, setConfirm] = useState(null);
  const actions = useArchiveActions('brand');

  const query = {
    search: params.search,
    is_active: params.status,
    ordering: 'display_order',
    page: params.page,
    page_size: PAGE_SIZE,
  };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'brands', query],
    queryFn: () => adminService.listBrands(query),
    placeholderData: keepPreviousData,
  });
  const brands = data?.results ?? [];

  const feature = useMutation({
    mutationFn: ({ slug, is_featured }) => adminService.updateBrand(slug, { is_featured }),
    onSuccess: actions.refresh,
  });

  const propsFor = (brand) => ({
    brand,
    onEdit: () => setEditing({ slug: brand.slug }),
    onArchive: () => setConfirm({ action: 'archive', item: brand }),
    onErase: () => setConfirm({ action: 'erase', item: brand }),
    onRestore: () => actions.restore.mutate(brand.slug),
    onFeature: () => feature.mutate({ slug: brand.slug, is_featured: !brand.is_featured }),
    restoring: actions.restore.isPending && actions.restore.variables === brand.slug,
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary">Brands</h1>
          <p className="mt-1 text-sm text-text-secondary">
            The manufacturers shoppers can browse and filter by
            {data ? ` · ${data.pagination.total_items} found` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={paths.brands()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-text-secondary hover:bg-surface-100"
          >
            <Globe className="h-4 w-4" aria-hidden="true" /> View directory
          </Link>
          <button
            type="button"
            onClick={() => setEditing({})}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> New brand
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          value={filters.search}
          onChange={(search) => set({ search })}
          placeholder="Search by name or slug…"
        />
        <FilterTabs
          label="Status"
          tabs={STATUS_TABS}
          value={filters.status}
          onChange={(status) => set({ status })}
        />
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
          {VIEWS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn(
                'flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors',
                view === value
                  ? 'bg-accent-500 text-white shadow-sm'
                  : 'text-text-secondary hover:bg-surface-100',
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>

      {isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-56 w-full" rounded="rounded-2xl" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load the brands" onRetry={refetch} />
      ) : brands.length === 0 ? (
        <EmptyState
          icon={Tags}
          title={isFiltered ? 'No brands match your filters' : 'No brands yet'}
          description={isFiltered ? undefined : 'Products need one, so create your first brand.'}
          actionLabel={isFiltered ? 'Clear filters' : 'New brand'}
          onAction={isFiltered ? clear : () => setEditing({})}
        />
      ) : view === 'grid' ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {brands.map((brand) => (
            <BrandCard key={brand.id} {...propsFor(brand)} />
          ))}
        </ul>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {brands.map((brand) => (
            <BrandRow key={brand.id} {...propsFor(brand)} />
          ))}
        </ul>
      )}
      {data?.pagination.total_pages > 1 && (
        <Pagination pagination={data.pagination} onPageChange={setPage} />
      )}

      {editing && <BrandFormModal slug={editing.slug} onClose={() => setEditing(null)} />}
      <ArchiveDialogs
        kind="brand"
        actions={actions}
        target={confirm}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
};

const FeatureButton = ({ brand, onFeature, className }) => (
  <button
    type="button"
    onClick={onFeature}
    aria-pressed={brand.is_featured}
    aria-label={`Feature ${brand.name}`}
    title={brand.is_featured ? 'Featured: click to undo' : 'Mark as featured'}
    className={cn(
      'rounded-full p-1.5 transition',
      brand.is_featured
        ? 'bg-amber-400 text-white'
        : 'bg-white/90 text-text-secondary hover:bg-amber-100 hover:text-amber-700',
      className,
    )}
  >
    <Star className={cn('h-4 w-4', brand.is_featured && 'fill-current')} aria-hidden="true" />
  </button>
);

const BrandButtons = ({ brand, onEdit, onArchive, onErase, onRestore, restoring }) => (
  <>
    <button type="button" onClick={onEdit} className={cn(BUTTON, PLAIN)}>
      <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
    </button>
    {brand.is_active ? (
      <button
        type="button"
        onClick={onArchive}
        className={cn(BUTTON, 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100')}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Archive
      </button>
    ) : (
      <>
        <button
          type="button"
          onClick={onRestore}
          disabled={restoring}
          className={cn(
            BUTTON,
            'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
          )}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore
        </button>
        <button
          type="button"
          onClick={onErase}
          className={cn(BUTTON, 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100')}
        >
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Delete
        </button>
      </>
    )}
  </>
);

const BrandCard = ({ brand, onFeature, ...actions }) => (
  <li
    className={cn(
      'flex flex-col overflow-hidden rounded-2xl border border-surface-200 bg-surface shadow-sm transition hover:shadow-md',
      !brand.is_active && 'opacity-75',
    )}
  >
    <div className="relative h-24 bg-gradient-to-br from-surface-100 via-surface-50 to-surface-200">
      {brand.banner && (
        <img src={mediaUrl(brand.banner)} alt="" className="h-full w-full object-cover" />
      )}
      <StatusBadge
        status={brand.is_active ? 'ACTIVE' : 'ARCHIVED'}
        size="sm"
        className="absolute left-2 top-2"
      />
      <FeatureButton brand={brand} onFeature={onFeature} className="absolute right-2 top-2 shadow" />
    </div>
    <div className="flex flex-1 flex-col px-4 pb-4">
      <div className="relative -mt-8 h-16 w-16 overflow-hidden rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-surface-200">
        <BrandLogo brand={brand} className="h-full w-full" />
      </div>
      <Link
        to={paths.adminBrandEdit(brand.slug)}
        className="mt-3 truncate font-heading text-base font-semibold text-text-primary hover:text-accent-600"
      >
        {brand.name}
      </Link>
      <p className="truncate text-xs text-text-secondary">/{brand.slug}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        {[
          ['Products', brand.product_count],
          ['Display order', brand.display_order],
        ].map(([term, value]) => (
          <div key={term} className="rounded-md bg-surface-50 px-2 py-1.5">
            <dt className="text-text-secondary">{term}</dt>
            <dd className="font-semibold text-text-primary">{value}</dd>
          </div>
        ))}
      </dl>
      {brand.website && (
        <a
          href={brand.website}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-w-0 items-center gap-1 text-xs text-accent-600 hover:text-accent-700"
        >
          <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{brand.website.replace(/^https?:\/\//, '')}</span>
          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
        </a>
      )}
      <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
        <BrandButtons brand={brand} {...actions} />
      </div>
    </div>
  </li>
);

const BrandRow = ({ brand, onFeature, ...actions }) => (
  <li
    className={cn(
      'flex flex-wrap items-center gap-3 rounded-xl border border-surface-200 bg-surface p-3 shadow-sm',
      !brand.is_active && 'opacity-75',
    )}
  >
    <BrandLogo brand={brand} className="h-10 w-10 shrink-0" />
    <div className="min-w-32 flex-1">
      <p className="flex items-center gap-2 text-sm font-semibold text-text-primary">
        <span className="truncate">{brand.name}</span>
        {!brand.is_active && <StatusBadge status="ARCHIVED" size="sm" />}
      </p>
      <p className="truncate text-xs text-text-secondary">
        /{brand.slug} · {brand.product_count} product{brand.product_count === 1 ? '' : 's'}
      </p>
    </div>
    <FeatureButton brand={brand} onFeature={onFeature} />
    <BrandButtons brand={brand} {...actions} />
  </li>
);

const BrandFormModal = ({ slug, onClose }) => {
  const { form, set, detail, save, canSave } = useBrandForm({ slug, onSaved: onClose });
  return (
    <Modal
      open
      onClose={save.isPending ? undefined : onClose}
      size="xl"
      title={slug ? `Edit ${detail.data?.name ?? 'brand'}` : 'New brand'}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={save.isPending}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="brand-form"
            disabled={!canSave}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {save.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            {slug ? 'Save changes' : 'Create brand'}
          </button>
        </>
      }
    >
      {detail.isError ? (
        <ErrorState title="Could not load the brand" onRetry={detail.refetch} />
      ) : slug && detail.isPending ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <form
          id="brand-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <BrandFields form={form} set={set} />
        </form>
      )}
    </Modal>
  );
};

export default AdminBrandsListPage;
