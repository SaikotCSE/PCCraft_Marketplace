// MyBuildsPage — authenticated list of the user's saved PC builds.
//
//   GET /api/v1/compatibility/builds/  →  { results: [...], ... }
//
// Each row shows name, updated-at, filled-count + a quick action bar:
//   - Load         → continue with it in the builder
//   - Share        → make it public and show the link
//   - Stop sharing → make it private again
//   - Delete

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Hammer,
  Lock,
  Share2,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import { usePCBuilder } from '@hooks/usePCBuilder';
import { compatibilityService } from '@services/compatibilityService';
import { cn } from '@utils/cn';
import { formatDateTime, formatPrice } from '@utils/formatters';
import { paths } from '@routes/routePaths';
import { SLOTS } from '@utils/pcSlots';

import ConfirmDialog from '@components/common/ConfirmDialog';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Pagination from '@components/products/Pagination';
import ShareBuildModal from '@components/compatibility/ShareBuildModal';

const BUILDS_KEY = ['my-builds'];
const ACTION =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary transition hover:bg-surface-50';

const MyBuildsPage = () => {
  usePageTitle('My Builds · PCCraft');

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);

  const { data, isPending, error, refetch } = useQuery({
    queryKey: [...BUILDS_KEY, page],
    queryFn: () => compatibilityService.listBuilds({ page, page_size: 20 }),
    placeholderData: keepPreviousData,
  });
  const reload = () => queryClient.invalidateQueries({ queryKey: BUILDS_KEY });

  const handleLoad = (build) => {
    usePCBuilder.getState().loadBuild(build);
    navigate(paths.pcBuilder());
  };

  const setPublic = async (build, isPublic) => {
    const updated = await compatibilityService.updateBuild(build.id, { is_public: isPublic });
    reload();
    return updated;
  };

  const remove = useMutation({
    mutationFn: (build) => compatibilityService.deleteBuild(build.id),
    onSuccess: (_, build) => {
      // Saving the build that is open in the builder makes a new one then.
      const builder = usePCBuilder.getState();
      if (builder.buildId === build.id) usePCBuilder.setState({ buildId: null, ownerId: null });
      toast.success('Build deleted.');
      if (data.results.length === 1 && page > 1) setPage(page - 1);
      reload();
    },
    onSettled: () => setDeleteTarget(null),
  });

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-text-secondary">
            <Hammer className="h-4 w-4" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Saved builds
            </span>
          </div>
          <h1 className="mt-1 font-heading text-2xl font-semibold text-text-primary">
            My PC Builds
          </h1>
        </div>

        <button
          type="button"
          onClick={() => navigate(paths.pcBuilder())}
          className="rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600"
        >
          + Start a new build
        </button>
      </header>

      {error && (
        <ErrorState
          className="mb-4"
          title="Could not load your builds."
          description={error.response?.data?.error?.message || 'Please try again.'}
          onRetry={refetch}
        />
      )}

      {error ? null : isPending ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-20 w-full animate-pulse rounded-xl bg-surface-200/60"
            />
          ))}
        </div>
      ) : data.results.length === 0 ? (
        <EmptyState
          icon={Hammer}
          title="No builds yet"
          description="Open the PC Builder, pick your parts, and hit Save to see them here."
          actionLabel="Open PC Builder"
          onAction={() => navigate(paths.pcBuilder())}
        />
      ) : (
        <ul className="space-y-3">
          {data.results.map((build) => {
            const filledCount = Object.values(build.slots || {}).filter(
              Boolean,
            ).length;
            return (
              <li
                key={build.id}
                className="relative rounded-xl border border-border bg-surface p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 pr-8 sm:pr-0">
                    <h2 className="truncate font-heading text-base font-semibold text-text-primary">
                      {build.name || 'Untitled build'}
                    </h2>
                    <p className="mt-0.5 text-xs text-text-secondary">
                      Updated {formatDateTime(build.updated_at || build.created_at)} ·{' '}
                      {filledCount}/{SLOTS.length} slots · {formatPrice(build.total_price || '0')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleLoad(build)}
                      className="rounded-md bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-accent-600"
                    >
                      Load
                    </button>

                    <button
                      type="button"
                      onClick={() => setShareTarget(build)}
                      className={ACTION}
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      {build.is_public ? 'Share link' : 'Share'}
                    </button>
                    {build.is_public && (
                      <button
                        type="button"
                        onClick={() =>
                          setPublic(build, false).then(
                            () => toast.success('The link no longer works.'),
                            () => {}, // the API client reports it
                          )
                        }
                        className={ACTION}
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Stop sharing
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(build)}
                      aria-label={`Delete ${build.name}`}
                      className="absolute right-2 top-2 rounded-md p-2.5 text-text-secondary transition hover:text-danger-700 sm:static sm:p-1.5"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Per-slot strip */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {SLOTS.map((slot) => {
                    const filled = build.slots?.[slot.key];
                    return (
                      <span
                        key={slot.key}
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                          filled
                            ? 'bg-accent-500/15 text-accent-700'
                            : 'bg-surface-200 text-text-secondary',
                        )}
                      >
                        {slot.label}
                      </span>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {data?.pagination.total_pages > 1 && (
        <Pagination className="mt-6" pagination={data.pagination} onPageChange={setPage} />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => remove.mutate(deleteTarget)}
        loading={remove.isPending}
        title="Delete this build?"
        description="This removes the saved build from your account. Components already in your cart are unaffected."
        confirmLabel="Delete"
        tone="danger"
      />

      <ShareBuildModal
        open={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        share={() => setPublic(shareTarget, true)}
      />
    </div>
  );
};

export default MyBuildsPage;