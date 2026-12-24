// PCBuilderPage — the heart of Module 8.
//
// Layout (spec frontend sub-spec lines 2993-3117):
//
//   ┌─────────────────────────────────┬──────────────────────────┐
//   │ <BuildNameInput/>               │  <BuildSummary/>          │
//   │ <BuildStatusAlert/> (top hints) │   (checklist, totals,     │
//   │                                 │    action buttons)         │
//   │ <SlotCard/> grid (2 cols)       │  <WattageDisplay/>         │
//   │   CPU, MOBO, RAM_1, RAM_2       │                           │
//   │   GPU, PSU, CASE, COOLER        │  <CompatibilityReport/>   │
//   │   SSD_1, SSD_2, HDD             │   (rule results)           │
//   └─────────────────────────────────┴──────────────────────────┘
//
// The store (usePCBuilder) keeps the build and asks the API whether the
// parts fit; this page only shows it.

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Flame, Info, Plus, RefreshCcw } from 'lucide-react';
import toast from 'react-hot-toast';

import { usePCBuilder } from '@hooks/usePCBuilder';

import BuildNameInput from '@components/compatibility/BuildNameInput';
import BuildSummary from '@components/compatibility/BuildSummary';
import CompatibilityReport from '@components/compatibility/CompatibilityReport';
import ComponentSelectModal from '@components/compatibility/ComponentSelectModal';
import ShareBuildModal from '@components/compatibility/ShareBuildModal';
import SlotCard from '@components/compatibility/SlotCard';
import WattageDisplay from '@components/compatibility/WattageDisplay';

import ErrorState from '@components/common/ErrorState';
import PageMeta from '@components/common/PageMeta';
import ProductImage from '@components/products/ProductImage';
import { useAuthStore } from '@context/useAuthStore';
import { paths } from '@routes/routePaths';
import { recommendationService } from '@services/recommendationService';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { SLOTS, slotsForCategory } from '@utils/pcSlots';

const PCBuilderPage = () => {
  const { parts, results, wattage, isChecking, error, dropped } = usePCBuilder();
  const { setSlot, check, saveBuild } = usePCBuilder.getState();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [activeSlot, setActiveSlot] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);

  // The build may be days old: prices, stock and rules can have changed.
  useEffect(() => {
    check();
  }, [check]);

  // Put together before signing in: keep it in the account from now on.
  useEffect(() => {
    const build = usePCBuilder.getState();
    if (!isAuthenticated || !build.startedAsGuest || build.isSaving) return;
    if (Object.keys(build.parts).length === 0) return;
    saveBuild().then(
      () => toast.success('Your build is saved to your account.'),
      () => {}, // the Save button is still there
    );
  }, [isAuthenticated, saveBuild]);

  const handlePicked = (slot, product) => {
    setSlot(slot.key, product);
    setActiveSlot(null);
  };
  const handleClear = (slot) => setSlot(slot.key, null);

  const {
    data: trending = [],
    isFetching: trendingLoading,
    isError: trendingError,
    refetch: loadTrending,
  } = useQuery({
    queryKey: ['trending', 'builder'],
    queryFn: async () => {
      const { results: products } = await recommendationService.getTrending({ limit: 24 });
      return products.filter((p) => slotsForCategory(p.category).length > 0).slice(0, 6);
    },
    staleTime: 5 * 60_000,
  });

  /** Fill the first free slot of its kind, or let the shopper swap one. */
  const handlePickTrending = (product) => {
    const slots = slotsForCategory(product.category);
    const free = slots.find((slot) => !parts[slot.key]);
    if (free) {
      setSlot(free.key, product);
      toast.success(`${free.label} added to your build.`);
    } else {
      setActiveSlot(slots[0]);
    }
  };

  const errorCount = results.filter((r) => r.status === 'ERROR').length;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageMeta
        title="PC Builder"
        description="Put your PC together part by part. The builder checks sockets, memory, size and power, and adds up the price."
        path={paths.pcBuilder()}
      />
      {/* Header */}
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <BuildNameInput />
          {!isAuthenticated && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-text-secondary">
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              Your build is saved locally. Sign in to back it up and share.
            </p>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ----- left: slot grid ----- */}
        <section
          aria-label="Components"
          className="lg:col-span-2"
        >
          {errorCount > 0 && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  {errorCount} compatibility issue
                  {errorCount === 1 ? ' needs' : 's need'} fixing.
                </p>
                <p className="mt-0.5 opacity-90">
                  Review the red rows in the report on the right and swap the
                  affected component.
                </p>
              </div>
            </div>
          )}

          {dropped.length > 0 && (
            <p
              role="status"
              className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800"
            >
              No longer on sale, so we took it out of your build: {dropped.join(', ')}.
            </p>
          )}

          {error && (
            <ErrorState
              className="mb-4"
              title="Could not run the compatibility check."
              description={error}
              onRetry={check}
            />
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SLOTS.map((slot, idx) => (
              <SlotCard
                key={slot.key}
                slot={slot}
                product={parts[slot.key]}
                onSelect={setActiveSlot}
                onClear={handleClear}
                style={{ animationDelay: `${idx * 60}ms` }}
              />
            ))}
          </div>

          {/* ----- Popular picks rail -----
              Fills the empty space below the slot grid (the right
              column sticks and runs longer than the slots). Each card
              drops into the matching empty slot with a single click.
          */}
          <section
            aria-label="Popular PC parts"
            className="relative mt-8 overflow-hidden rounded-2xl border border-border bg-surface/60 p-5 shadow-sm"
          >
            <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-accent-500/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-16 -left-16 h-40 w-40 rounded-full bg-emerald-500/10 blur-3xl" />

            <header className="relative mb-4 flex items-end justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-warning-700">
                  <Flame className="h-3 w-3" /> Trending
                </div>
                <h2 className="mt-1.5 font-heading text-lg font-semibold text-text-primary">
                  Popular picks to start your build
                </h2>
                <p className="mt-0.5 text-xs text-text-secondary">
                  One-click to drop into the matching empty slot.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadTrending()}
                disabled={trendingLoading}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-50 px-2.5 py-1 text-[11px] font-semibold text-text-secondary transition hover:bg-surface-100 disabled:opacity-60"
                aria-label="Refresh suggestions"
              >
                <RefreshCcw className={cn('h-3 w-3', trendingLoading && 'animate-spin')} />
                Refresh
              </button>
            </header>

            {trendingError && !trendingLoading && (
              <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-800">
                Could not load suggestions.
              </div>
            )}

            <div className="relative">
              {trendingLoading && trending.length === 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={i}
                      className="h-28 animate-pulse rounded-xl bg-surface-200/60"
                    />
                  ))}
                </div>
              ) : trending.length === 0 ? (
                <div className="rounded-xl border border-dashed border-surface-300 bg-surface-50 px-4 py-6 text-center text-sm text-text-secondary">
                  No popular parts right now — try browsing the catalog.
                </div>
              ) : (
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {trending.map((p) => {
                    const price = p.effective_price;
                    const brand = p.brand?.name;
                    const cat = p.category?.name;
                    const slotFilled = slotsForCategory(p.category).every(
                      (slot) => parts[slot.key],
                    );
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => handlePickTrending(p)}
                          className={cn(
                            'group relative flex h-full w-full items-center gap-3 overflow-hidden rounded-xl border bg-surface-50 p-3 text-left transition-all',
                            'hover:-translate-y-0.5 hover:border-accent-500/40 hover:shadow-md',
                            slotFilled
                              ? 'border-surface-200'
                              : 'border-emerald-500/30 hover:bg-surface',
                          )}
                        >
                          <ProductImage
                            src={p.primary_image}
                            category={p.category}
                            className="h-16 w-16 shrink-0 rounded-lg object-cover ring-1 ring-surface-300"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-1 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                              {cat || '—'}
                              {brand && (
                                <>
                                  <span className="mx-1 opacity-50">·</span>
                                  <span>{brand}</span>
                                </>
                              )}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-text-primary">
                              {p.name}
                            </div>
                            <div className="mt-1 flex items-center gap-2">
                              {price !== null && price !== undefined && (
                                <span className="font-heading text-sm font-bold text-accent-600">
                                  {formatPrice(price)}
                                </span>
                              )}
                              <span
                                className={cn(
                                  'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                                  slotFilled
                                    ? 'bg-amber-500/15 text-warning-700'
                                    : 'bg-emerald-500/15 text-emerald-700',
                                )}
                              >
                                {slotFilled ? (
                                  <>Swap</>
                                ) : (
                                  <>
                                    <Plus className="h-2.5 w-2.5" />
                                    Add
                                  </>
                                )}
                              </span>
                            </div>
                          </div>

                          {/* Subtle hover arrow */}
                          <ArrowRight
                            className="absolute right-3 top-3 h-3.5 w-3.5 text-text-secondary opacity-0 transition-opacity group-hover:opacity-100"
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </section>

        {/* ----- right: summary column ----- */}
        <aside
          aria-label="Build summary"
          className="space-y-4 lg:sticky lg:top-6 lg:self-start"
        >
          <BuildSummary onShare={() => setShareOpen(true)} />

          <WattageDisplay wattage={wattage} />

          <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
            <h3 className="mb-3 font-heading text-sm font-semibold uppercase tracking-wide text-text-secondary">
              Compatibility Report
            </h3>
            <CompatibilityReport
              results={results}
              loading={isChecking}
            />
          </div>
        </aside>
      </div>

      {/* Modals */}
      <ComponentSelectModal
        slot={activeSlot}
        parts={parts}
        open={Boolean(activeSlot)}
        onClose={() => setActiveSlot(null)}
        onPick={handlePicked}
      />

      <ShareBuildModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        share={() => saveBuild({ is_public: true })}
      />
    </div>
  );
};

export default PCBuilderPage;
