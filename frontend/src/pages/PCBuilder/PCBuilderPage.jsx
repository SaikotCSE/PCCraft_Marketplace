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
// Mount-time behaviour:
//   - If the store has any persisted slots (localStorage), kick a
//     `recheckNow()` so the panel updates from current engine data
//     rather than the stale snapshot from the last session.
//   - On auth flip false→true the global login migrator in
//     `usePCBuilder` POSTs the build to /api/v1/builds/.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, Flame, Info, Plus, RefreshCcw } from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import { usePCBuilder } from '@hooks/usePCBuilder';

import BuildNameInput from '@components/compatibility/BuildNameInput';
import BuildSummary from '@components/compatibility/BuildSummary';
import CompatibilityReport from '@components/compatibility/CompatibilityReport';
import ComponentSelectModal from '@components/compatibility/ComponentSelectModal';
import ShareBuildModal from '@components/compatibility/ShareBuildModal';
import SlotCard from '@components/compatibility/SlotCard';
import WattageDisplay from '@components/compatibility/WattageDisplay';

import ErrorState from '@components/common/ErrorState';
import { useAuthStore } from '@context/useAuthStore';
import { recommendationService } from '@services/recommendationService';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { SLOTS } from '@utils/pcSlots';

// Map a trending product's `category.slug` (always singular — seeded
// from `apps/categories`) to the PC Builder slot key that should
// receive it. The frontend `pcSlots.js` carries plural slugs (legacy),
// so we normalise by stripping the trailing 's' before matching. This
// makes the mapping resilient if the slot list ever adds new entries.
function slotKeysForCategorySlug(categorySlug) {
  if (!categorySlug) return [];
  const target = String(categorySlug).toLowerCase();
  return SLOTS.filter((s) => {
    const slotSlug = String(s.categorySlug || '').toLowerCase();
    return (
      slotSlug === target ||
      slotSlug === `${target}s` ||
      slotSlug.replace(/s$/, '') === target
    );
  }).map((s) => s.key);
}

const PCBuilderPage = () => {
  usePageTitle('PC Builder · PCCraft');

  const slots = usePCBuilder((s) => s.slots);
  const slotProducts = usePCBuilder((s) => s.slotProducts) || {};
  const results = usePCBuilder((s) => s.results);
  const wattage = usePCBuilder((s) => s.wattage);
  const isChecking = usePCBuilder((s) => s.isChecking);
  const error = usePCBuilder((s) => s.error);
  const setSlot = usePCBuilder((s) => s.setSlot);
  const clearSlot = usePCBuilder((s) => s.clearSlot);
  const recheckNow = usePCBuilder((s) => s.recheckNow);
  const migratedOnLogin = usePCBuilder((s) => s.migratedOnLogin);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  // Which slot is the modal currently editing? null = closed.
  const [activeSlot, setActiveSlot] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);

  // Re-run the engine on mount so the right-hand panel reflects the
  // current store, not the last-session's snapshot.
  useEffect(() => {
    const hasAny = Object.values(slots || {}).some(
      (v) => v !== null && v !== undefined && v !== '',
    );
    if (hasAny) recheckNow();
    // Intentional: only on mount. The store handles every later change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One-time toast after a login-migration so the user knows what happened.
  useEffect(() => {
    if (migratedOnLogin) {
      toast.success('Your anonymous build was saved to your account.');
    }
  }, [migratedOnLogin]);

  const handleSelect = useCallback((slot) => {
    setActiveSlot(slot);
  }, []);

  const handlePicked = useCallback(
    (slot, product) => {
      // product may be null if the modal closes without a selection.
      if (!product?.id) {
        setActiveSlot(null);
        return;
      }
      setSlot(slot.key, String(product.id), product);
      setActiveSlot(null);
    },
    [setSlot],
  );

  const handleModalClose = useCallback(() => setActiveSlot(null), []);

  const handleClear = useCallback(
    (slot) => {
      clearSlot(slot.key);
    },
    [clearSlot],
  );

  const handleShare = useCallback(async () => {
    if (!isAuthenticated) {
      toast.error('Sign in to share your build.');
      return;
    }
    setShareOpen(true);
  }, [isAuthenticated]);

  // ----- Trending / suggested parts -----
  // The left column (slots grid) finishes well above the right column
  // (summary + wattage + report). Fill the empty space with a small
  // "Popular picks" rail of trending PC parts the user can drop into
  // their build with a single click.
  const [trending, setTrending] = useState([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [trendingError, setTrendingError] = useState(null);

  const loadTrending = useCallback(async () => {
    setTrendingLoading(true);
    setTrendingError(null);
    try {
      const data = await recommendationService.getTrending({ limit: 8 });
      const list = data?.results || data || [];
      // Only show PC-part categories (skip laptop / monitor / peripherals).
      const PC_SLUGS = new Set([
        'cpu', 'motherboard', 'ram', 'gpu', 'power-supply',
        'cpu-cooler', 'pc-case', 'ssd', 'hdd',
      ]);
      const filtered = (Array.isArray(list) ? list : [])
        .filter((p) => PC_SLUGS.has(String(p?.category?.slug || '').toLowerCase()))
        .slice(0, 6);
      setTrending(filtered);
    } catch (err) {
      setTrendingError(err?.message || 'Could not load suggestions.');
    } finally {
      setTrendingLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrending();
  }, [loadTrending]);

  /**
   * Drop a trending product into the first empty matching slot. If
   * every matching slot is already filled, beep and open the modal on
   * the first one so the user can swap. If the category doesn't map to
   * any slot (shouldn't happen given our filter), open the picker.
   */
  const handlePickTrending = useCallback(
    (product) => {
      const slotKeys = slotKeysForCategorySlug(product?.category?.slug);
      if (slotKeys.length === 0) {
        toast('No matching slot for this category yet.', { icon: 'ℹ️' });
        return;
      }
      const emptyKey = slotKeys.find((k) => !slots?.[k]);
      if (emptyKey) {
        const slot = SLOTS.find((s) => s.key === emptyKey);
        setSlot(emptyKey, String(product.id), product);
        toast.success(`${slot?.label} added to your build.`);
        return;
      }
      // All matching slots filled — open the first to swap.
      const slot = SLOTS.find((s) => s.key === slotKeys[0]);
      setActiveSlot(slot);
      toast(`All ${slotKeys.length} ${slot?.label} slots are filled — pick another.`, {
        icon: '⚠️',
      });
    },
    [slots, setSlot],
  );

  // Top-of-page alert if any ERROR rule is firing.
  const errorCount = useMemo(
    () => (results || []).filter((r) => r.status === 'ERROR').length,
    [results],
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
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
              className="mb-4 flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-100"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-300"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  {errorCount} compatibility issue
                  {errorCount === 1 ? '' : 's'} need fixing.
                </p>
                <p className="mt-0.5 opacity-90">
                  Review the red rows in the report on the right and swap the
                  affected component.
                </p>
              </div>
            </div>
          )}

          {error && (
            <ErrorState
              className="mb-4"
              title="Could not run the compatibility check."
              description={error}
              onRetry={recheckNow}
            />
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SLOTS.map((slot, idx) => {
              const filledProduct = slotProducts[slot.key];
              return (
                <SlotCard
                  key={slot.key}
                  slot={slot}
                  product={filledProduct || null}
                  onSelect={handleSelect}
                  onClear={handleClear}
                  className={cn(
                    filledProduct && 'shadow-sm',
                  )}
                  style={{ animationDelay: `${idx * 60}ms` }}
                />
              );
            })}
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
                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-700">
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
                onClick={loadTrending}
                disabled={trendingLoading}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-50 px-2.5 py-1 text-[11px] font-semibold text-text-secondary transition hover:bg-surface-100 disabled:opacity-60"
                aria-label="Refresh suggestions"
              >
                <RefreshCcw className={cn('h-3 w-3', trendingLoading && 'animate-spin')} />
                Refresh
              </button>
            </header>

            {trendingError && !trendingLoading && (
              <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {trendingError}
              </div>
            )}

            <div className="relative">
              {trendingLoading && trending.length === 0 ? (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-busy="true">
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
                <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                  {trending.map((p) => {
                    const thumb =
                      p.primary_image ||
                      p.thumbnail_url ||
                      p.images?.[0]?.image ||
                      null;
                    const price = p.effective_price ?? p.discounted_price ?? p.base_price;
                    const brand = p.brand?.name;
                    const cat = p.category?.name;
                    const matchingSlotKeys = slotKeysForCategorySlug(p.category?.slug);
                    const slotKey = matchingSlotKeys.find((k) => !slots?.[k]) || matchingSlotKeys[0];
                    const slotFilled = slots?.[slotKey];
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => handlePickTrending(p)}
                          disabled={!slotKey}
                          aria-label={`Add ${p.name} to ${cat || 'your build'}`}
                          className={cn(
                            'group relative flex h-full w-full items-center gap-3 overflow-hidden rounded-xl border bg-surface-50 p-3 text-left transition-all',
                            'hover:-translate-y-0.5 hover:border-accent-500/40 hover:shadow-md',
                            slotFilled
                              ? 'border-surface-200'
                              : 'border-emerald-500/30 hover:bg-surface',
                          )}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt=""
                              className="h-16 w-16 shrink-0 rounded-lg object-cover ring-1 ring-surface-300"
                              loading="lazy"
                            />
                          ) : (
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-surface-200 text-[10px] font-semibold uppercase text-text-secondary">
                              {cat?.[0] || '?'}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-1 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                              {cat || '—'}
                              {brand && (
                                <>
                                  <span className="mx-1 opacity-50">·</span>
                                  <span className="opacity-80">{brand}</span>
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
                                    ? 'bg-amber-500/15 text-amber-700'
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
          <BuildSummary onShare={handleShare} />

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
        slots={slots}
        open={Boolean(activeSlot)}
        onClose={handleModalClose}
        onPick={handlePicked}
      />

      <ShareBuildModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
};

export default PCBuilderPage;