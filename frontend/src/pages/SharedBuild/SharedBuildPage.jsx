// SharedBuildPage — public read-only view of someone else's PC build.
//
//   GET /api/v1/compatibility/builds/share/:token/
//
// Renders the same two-column shell as PCBuilderPage (slot grid left,
// summary right) but every slot is locked into read-only mode.
// Anyone can put the parts in their cart or copy the build to their builder.

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Eye,
  Hammer,
  ShoppingBag,
  Copy as CopyIcon,
  Check,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { useAddPartsToCart } from '@hooks/useAddPartsToCart';
import { usePCBuilder } from '@hooks/usePCBuilder';
import { compatibilityService } from '@services/compatibilityService';
import { copyText } from '@utils/copyText';
import { formatDateTime, formatPrice } from '@utils/formatters';
import { paths } from '@routes/routePaths';
import { SLOTS } from '@utils/pcSlots';

import ErrorState from '@components/common/ErrorState';
import PageMeta from '@components/common/PageMeta';
import EmptyState from '@components/common/EmptyState';
import SlotCard from '@components/compatibility/SlotCard';
import WattageDisplay from '@components/compatibility/WattageDisplay';
import CompatibilityReport from '@components/compatibility/CompatibilityReport';

const SharedBuildPage = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const [linkCopied, setLinkCopied] = useState(false);
  const { addParts, adding } = useAddPartsToCart();

  const { data: build, isPending, error, refetch } = useQuery({
    queryKey: ['shared-build', token],
    queryFn: () => compatibilityService.getSharedBuild(token),
  });

  const parts = SLOTS.map((slot) => build?.slots[slot.key]).filter(Boolean);

  const handleClone = () => {
    usePCBuilder.getState().copyBuild(build);
    toast.success('Copied to your builder.');
    navigate(paths.pcBuilder());
  };

  const handleCopyLink = async () => {
    try {
      await copyText(window.location.href);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      toast.error('Could not copy the link.');
    }
  };

  if (isPending) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="h-40 w-full animate-pulse rounded-xl bg-surface-200/60" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 w-full animate-pulse rounded-xl bg-surface-200/60"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    const isGone = error.response?.status === 404;
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 lg:px-8">
        {isGone ? (
          <EmptyState
            icon={Eye}
            title="Build not found"
            description="The link is wrong, or the owner stopped sharing this build."
          />
        ) : (
          <ErrorState title="Couldn't load this build" onRetry={refetch} />
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageMeta title={build.name || 'Shared build'} path={paths.sharedBuild(token)} />
      {/* Header */}
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-text-secondary">
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Shared build
            </span>
          </div>
          <h1 className="mt-1 font-heading text-2xl font-semibold text-text-primary">
            {build.name || 'Untitled build'}
          </h1>
          <p className="mt-1 text-xs text-text-secondary">
            Updated {formatDateTime(build.updated_at)} · {parts.length}/{SLOTS.length} slots filled · {formatPrice(build.total_price || '0')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary transition hover:bg-surface-50"
          >
            {linkCopied ? (
              <Check className="h-4 w-4 text-emerald-500" />
            ) : (
              <CopyIcon className="h-4 w-4" />
            )}
            Copy link
          </button>
          <button
            type="button"
            onClick={handleClone}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary transition hover:bg-surface-50 disabled:opacity-60"
          >
            <Hammer className="h-4 w-4" />
            Copy to my builder
          </button>
          <button
            type="button"
            onClick={() => addParts(parts)}
            disabled={adding || parts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600 disabled:opacity-60"
          >
            <ShoppingBag className="h-4 w-4" />
            {adding ? 'Adding…' : 'Add all to cart'}
          </button>
        </div>
      </header>

      {/* Two-column layout */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        {/* Slot grid */}
        <section
          aria-label="Build slots"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          {SLOTS.map((slot) => {
            const product = build.slots?.[slot.key];
            return (
              <SlotCard
                key={slot.key}
                slot={slot}
                product={product || null}
                readOnly
              />
            );
          })}
        </section>

        {/* Right rail */}
        <aside className="space-y-4">
          <WattageDisplay wattage={build.wattage} />
          <CompatibilityReport results={build.compatibility_results} />

          <div className="rounded-xl border border-border bg-surface p-4 text-sm text-text-secondary">
            <p className="font-semibold text-text-primary">Read-only view</p>
            <p className="mt-1 text-xs">
              Copy this build to make your own changes, or add its parts straight to your cart.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default SharedBuildPage;
