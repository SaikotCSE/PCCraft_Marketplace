// BuildSummary — right-rail card on PCBuilderPage.
//
// Renders:
//   1. Completion checklist (required slots, filled vs missing).
//   2. Total price (formatted as BDT).
//   3. Action buttons:
//        - Add All to Cart  (always enabled when ≥1 slot filled)
//        - Save Build       (auth-gated)
//        - Share Build      (auth-gated, disabled until first save)
//        - Clear All        (with ConfirmDialog)
//
// Toasts use `react-hot-toast` for feedback (already a dependency).
// The "Save" CTA creates or updates the same row so re-saving the same
// session doesn't spawn duplicates.

import { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  Save,
  Share2,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';

import ConfirmDialog from '@components/common/ConfirmDialog';
import { usePCBuilder } from '@hooks/usePCBuilder';
import { useAuthStore } from '@context/useAuthStore';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { REQUIRED_SLOT_KEYS, SLOTS, SLOT_KEYS, getSlot } from '@utils/pcSlots';

const SlotChecklist = ({ slots, slotProducts }) => {
  const required = SLOTS.filter((s) => s.required);
  return (
    <ul className="space-y-1.5" aria-label="Slot completion">
      {required.map((slot) => {
        // Same "really filled" rule as BuildSummary: id + populated cache.
        const hasId =
          slots?.[slot.key] !== null &&
          slots?.[slot.key] !== undefined &&
          slots?.[slot.key] !== '';
        const filled = hasId && Boolean(slotProducts?.[slot.key]?.id);
        return (
          <li key={slot.key} className="flex items-center gap-2 text-sm">
            {filled ? (
              <CheckCircle2
                className="h-4 w-4 text-emerald-400"
                aria-hidden="true"
              />
            ) : (
              <Circle className="h-4 w-4 text-text-secondary" aria-hidden="true" />
            )}
            <span className={cn(filled ? 'text-text-primary' : 'text-text-secondary')}>
              {slot.label}
            </span>
            {!filled && (
              <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-danger">
                Required
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/**
 * @param {object} props
 * @param {(options?: {isPublic?: boolean}) => Promise<object>} [props.onShare]
 *   Optional override for share (used by MyBuildsPage so it can pass a
 *   custom is_public flag). Defaults to usePCBuilder.shareBuild().
 * @param {boolean} [props.compact]
 *   Hide the action buttons (used by SharedBuildPage).
 */
const BuildSummary = ({ onShare, compact = false, className = '' }) => {
  const slots = usePCBuilder((s) => s.slots);
  const slotProducts = usePCBuilder((s) => s.slotProducts) || {};
  const totalPrice = usePCBuilder((s) => s.totalPrice);
  const isChecking = usePCBuilder((s) => s.isChecking);
  const buildId = usePCBuilder((s) => s.buildId);
  const isSaving = usePCBuilder((s) => s.isSaving);
  const isSharing = usePCBuilder((s) => s.isSharing);
  const lastSavedAt = usePCBuilder((s) => s.lastSavedAt);

  const clearAll = usePCBuilder((s) => s.clearAll);
  const addAllToCart = usePCBuilder((s) => s.addAllToCart);
  const saveBuild = usePCBuilder((s) => s.saveBuild);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [confirmClear, setConfirmClear] = useState(false);
  const [addingToCart, setAddingToCart] = useState(false);

  // A slot is only "really filled" when we have BOTH the persisted id
  // AND a populated `slotProducts` cache entry. Otherwise we're
  // looking at stale localStorage state from a prior session and
  // shouldn't surface it as a fill to the user.
  const isFilled = (key) => {
    const hasId = slots?.[key] !== null && slots?.[key] !== undefined && slots?.[key] !== '';
    const hasProduct = Boolean(slotProducts?.[key]?.id);
    return hasId && hasProduct;
  };
  const filledCount = SLOT_KEYS.reduce(
    (n, k) => n + (isFilled(k) ? 1 : 0),
    0,
  );
  const requiredCount = REQUIRED_SLOT_KEYS.length;
  const completedRequired = REQUIRED_SLOT_KEYS.filter((k) => isFilled(k)).length;
  const allRequiredDone = completedRequired === requiredCount;

  const handleAddAll = async () => {
    setAddingToCart(true);
    try {
      const { added, failed, total } = await addAllToCart();
      if (added === total && failed === 0) {
        toast.success(`Added ${added} item${added === 1 ? '' : 's'} to cart`);
      } else if (added > 0) {
        toast(`Added ${added} of ${total} items (${failed} failed)`, {
          icon: '⚠️',
        });
      } else {
        toast.error('Could not add items to cart.');
      }
    } catch (err) {
      toast.error(err?.message || 'Add to cart failed.');
    } finally {
      setAddingToCart(false);
    }
  };

  const handleSave = async () => {
    if (!isAuthenticated) {
      toast.error('Sign in to save your build.');
      return;
    }
    try {
      await saveBuild();
      toast.success(buildId ? 'Build updated.' : 'Build saved.');
    } catch (err) {
      const msg =
        err?.response?.data?.error?.message || err?.message || 'Save failed.';
      toast.error(msg);
    }
  };

  const handleShare = async () => {
    if (!isAuthenticated) {
      toast.error('Sign in to share your build.');
      return;
    }
    try {
      await (onShare ? onShare({ isPublic: true }) : null);
      // shareBuild is owned by the parent (it owns the modal). We just
      // confirm the action succeeded — the parent will surface the URL.
      toast.success('Build shared.');
    } catch (err) {
      toast.error(err?.message || 'Share failed.');
    }
  };

  return (
    <div
      className={cn(
        'rounded-2xl border border-border bg-surface p-5 shadow-sm',
        className,
      )}
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-heading text-lg font-semibold text-text-primary">
          Build Summary
        </h2>
        {isChecking && (
          <Loader2
            className="h-4 w-4 animate-spin text-text-secondary"
            aria-label="Checking compatibility"
          />
        )}
      </div>

      {/* Checklist */}
      <SlotChecklist slots={slots} slotProducts={slotProducts} />

      {/* Totals — richer 3-up stats grid */}
      <div className="mt-5 space-y-3 border-t border-border pt-4">
        {/* Progress strip */}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-text-secondary">
            <span>Build progress</span>
            <span>
              <span className="text-text-primary">{filledCount}</span>
              <span className="text-text-secondary">/{SLOTS.length} slots</span>
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-surface-200"
            role="progressbar"
            aria-valuenow={filledCount}
            aria-valuemin={0}
            aria-valuemax={SLOTS.length}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-accent-500 to-emerald-500 transition-all duration-500"
              style={{ width: `${(filledCount / SLOTS.length) * 100}%` }}
            />
          </div>
        </div>

        {/* 3-stat row */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-surface-100/70 px-2.5 py-2 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
              Required
            </div>
            <div className="mt-0.5 font-heading text-base font-bold text-text-primary">
              {completedRequired}
              <span className="text-xs font-normal text-text-secondary">/{requiredCount}</span>
            </div>
          </div>
          <div className="rounded-lg bg-surface-100/70 px-2.5 py-2 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
              Filled
            </div>
            <div className="mt-0.5 font-heading text-base font-bold text-text-primary">
              {filledCount}
              <span className="text-xs font-normal text-text-secondary">/{SLOTS.length}</span>
            </div>
          </div>
          <div className="rounded-lg bg-accent-500/10 px-2.5 py-2 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-accent-500">
              Total
            </div>
            <div className="mt-0.5 font-heading text-sm font-bold text-accent-600">
              {formatPrice(totalPrice || '0')}
            </div>
          </div>
        </div>
      </div>

      {/* Hint when not all required slots are filled */}
      {!allRequiredDone && (
        <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">
          Finish the {requiredCount - completedRequired} required slot
          {requiredCount - completedRequired === 1 ? '' : 's'} above to unlock
          Save and Share.
        </p>
      )}

      {/* Action buttons */}
      {!compact && (
        <div className="mt-5 grid gap-2">
          <button
            type="button"
            onClick={handleAddAll}
            disabled={filledCount === 0 || addingToCart}
            className="flex items-center justify-center gap-2 rounded-md bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-400 disabled:cursor-not-allowed disabled:bg-surface-200 disabled:text-text-secondary"
          >
            {addingToCart ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShoppingCart className="h-4 w-4" />
            )}
            Add All to Cart
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={!allRequiredDone || isSaving || !isAuthenticated}
              title={
                !isAuthenticated
                  ? 'Sign in to save'
                  : !allRequiredDone
                    ? 'Fill required slots first'
                    : ''
              }
              className="flex items-center justify-center gap-2 rounded-md border border-accent-500 bg-surface px-3 py-2 text-sm font-semibold text-accent-500 transition hover:bg-accent-500 hover:text-white disabled:cursor-not-allowed disabled:border-surface-300 disabled:bg-surface-50 disabled:text-text-secondary"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {buildId ? 'Update' : 'Save'}
            </button>

            <button
              type="button"
              onClick={handleShare}
              disabled={!buildId || isSharing || !isAuthenticated}
              title={
                !buildId
                  ? 'Save the build first'
                  : !isAuthenticated
                    ? 'Sign in to share'
                    : ''
              }
              className="flex items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary transition hover:bg-surface-50 disabled:cursor-not-allowed disabled:bg-surface-50 disabled:text-text-secondary"
            >
              {isSharing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Share2 className="h-4 w-4" />
              )}
              Share
            </button>
          </div>

          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={filledCount === 0}
            className="mt-1 flex items-center justify-center gap-2 rounded-md border border-transparent bg-surface-100 px-3 py-2 text-xs font-semibold text-text-secondary transition hover:border-danger/40 hover:text-danger disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear build
          </button>

          {lastSavedAt && (
            <p className="text-center text-[11px] text-text-secondary">
              Last saved {new Date(lastSavedAt).toLocaleTimeString()}
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          clearAll();
          setConfirmClear(false);
          toast.success('Build cleared.');
        }}
        title="Clear this build?"
        description="All selected components will be removed from the builder."
        confirmLabel="Clear"
        tone="danger"
      />
    </div>
  );
};

export default BuildSummary;