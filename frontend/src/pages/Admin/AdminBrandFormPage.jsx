// AdminBrandFormPage — create a brand (/admin/brands/new) or edit one
// (/admin/brands/:slug/edit), with a preview of its card.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Loader2, RotateCcw, Save, Trash2 } from 'lucide-react';

import ArchiveDialogs from '@components/admin/ArchiveDialogs';
import BrandFields from '@components/admin/BrandFields';
import BrandLogo from '@components/common/BrandLogo';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import { useArchiveActions } from '@hooks/useArchiveActions';
import { useBrandForm } from '@hooks/useBrandForm';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { mediaUrl } from '@utils/mediaUrl';

const AdminBrandFormPage = () => {
  const { slug } = useParams();
  usePageTitle(`${slug ? 'Edit' : 'New'} brand · Admin · PCCraft`);
  const navigate = useNavigate();
  const toList = () => navigate(paths.adminBrands());

  const { form, set, detail, save, canSave } = useBrandForm({ slug, onSaved: toList });
  const actions = useArchiveActions('brand');
  const [confirm, setConfirm] = useState(null);
  const brand = detail.data;

  if (slug && detail.isPending) return <Skeleton className="h-96 w-full" rounded="rounded-2xl" />;
  if (detail.isError) {
    return (
      <ErrorState
        title="Could not load the brand"
        description="It may have been deleted."
        onRetry={detail.refetch}
      >
        <Link to={paths.adminBrands()} className="mt-3 text-sm font-medium text-accent-600">
          Back to brands
        </Link>
      </ErrorState>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={paths.adminBrands()}
            className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to brands
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-bold text-text-primary">
            {brand ? `Edit ${brand.name}` : 'New brand'}
          </h1>
        </div>
        {brand && (
          <div className="flex items-center gap-2">
            <Link
              to={`${paths.products()}?brand=${encodeURIComponent(brand.slug)}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-100"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> View products
            </Link>
            {brand.is_active ? (
              <button
                type="button"
                onClick={() => setConfirm({ action: 'archive', item: brand })}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Archive
              </button>
            ) : (
              <button
                type="button"
                onClick={() => actions.restore.mutate(brand.slug)}
                disabled={actions.restore.isPending}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore
              </button>
            )}
          </div>
        )}
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]"
      >
        <section className="rounded-2xl border border-surface-200 bg-surface p-5 shadow-sm">
          <BrandFields form={form} set={set} />
        </section>

        <aside className="space-y-4 lg:sticky lg:top-20">
          <div className="overflow-hidden rounded-2xl border border-surface-200 bg-surface shadow-sm">
            <div className="h-20 bg-gradient-to-br from-surface-100 via-surface-50 to-surface-200">
              {form.banner.url && (
                <img
                  src={mediaUrl(form.banner.url)}
                  alt=""
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="px-4 pb-4">
              <div className="relative -mt-8 h-16 w-16 overflow-hidden rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-surface-200">
                <BrandLogo
                  key={`${form.logo.url}|${brand?.slug}`}
                  brand={{ name: form.name || '?', logo: form.logo.url, slug: brand?.slug }}
                  className="h-full w-full"
                />
              </div>
              <p className="mt-2 font-heading text-base font-semibold text-text-primary">
                {form.name || 'Brand name'}
              </p>
              <p className="mt-1 line-clamp-3 text-xs text-text-secondary">
                {form.description || 'A short description will appear here.'}
              </p>
              <StatusBadge
                status={form.is_active ? 'ACTIVE' : 'ARCHIVED'}
                size="sm"
                className="mt-2"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <button
              type="submit"
              disabled={!canSave}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {save.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              {slug ? 'Save changes' : 'Create brand'}
            </button>
            <Link
              to={paths.adminBrands()}
              className="rounded-md border border-border bg-surface px-4 py-2 text-center text-sm font-medium hover:bg-surface-100"
            >
              Cancel
            </Link>
          </div>
        </aside>
      </form>

      <ArchiveDialogs
        kind="brand"
        actions={actions}
        target={confirm}
        onClose={() => setConfirm(null)}
        onDone={toList}
      />
    </div>
  );
};

export default AdminBrandFormPage;
