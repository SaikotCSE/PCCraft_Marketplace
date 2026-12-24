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
import { useAddPartsToCart } from '@hooks/useAddPartsToCart';
import { usePCBuilder } from '@hooks/usePCBuilder';
import { useAuthStore } from '@context/useAuthStore';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { REQUIRED_SLOT_KEYS, SLOTS } from '@utils/pcSlots';
import { toastError } from '@utils/toastError';

const SlotChecklist = ({ parts }) => (
  <ul className="space-y-1.5" aria-label="Required parts">
    {SLOTS.filter((slot) => slot.required).map((slot) => {
      const filled = Boolean(parts[slot.key]);
      const Icon = filled ? CheckCircle2 : Circle;
      return (
        <li key={slot.key} className="flex items-center gap-2 text-sm">
          <Icon
            className={cn('h-4 w-4', filled ? 'text-emerald-500' : 'text-text-secondary')}
            aria-hidden="true"
          />
          <span className={filled ? 'text-text-primary' : 'text-text-secondary'}>
            {slot.label}
          </span>
          {!filled && (
            <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-danger-700">
              Required
            </span>
          )}
        </li>
      );
    })}
  </ul>
);

/**
 * @param {object} props
 * @param {() => void} props.onShare  Opens the share dialog.
 */
const BuildSummary = ({ onShare, className = '' }) => {
  const { parts, totalPrice, isChecking, buildId, isSaving, lastSavedAt } = usePCBuilder();
  const { clearAll, saveBuild } = usePCBuilder.getState();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { addParts, adding: addingToCart } = useAddPartsToCart();
  const [confirmClear, setConfirmClear] = useState(false);

  const filledCount = Object.keys(parts).length;
  const requiredCount = REQUIRED_SLOT_KEYS.length;
  const completedRequired = REQUIRED_SLOT_KEYS.filter((key) => parts[key]).length;
  const allRequiredDone = completedRequired === requiredCount;

  const handleAddAll = () => addParts(Object.values(parts));

  const handleSave = async () => {
    try {
      await saveBuild();
      toast.success(buildId ? 'Build updated.' : 'Build saved.');
    } catch (err) {
      toastError(err, 'Could not save the build.');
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
      <SlotChecklist parts={parts} />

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
            aria-label="Slots filled"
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
        <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800">
          Finish the {requiredCount - completedRequired} required slot
          {requiredCount - completedRequired === 1 ? '' : 's'} above to unlock
          Save and Share.
        </p>
      )}

      {/* Action buttons */}
      <div className="mt-5 grid gap-2">
        <button
          type="button"
          onClick={handleAddAll}
          disabled={filledCount === 0 || addingToCart}
          className="flex items-center justify-center gap-2 rounded-md bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:bg-surface-200 disabled:text-text-secondary"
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
            onClick={onShare}
            disabled={!buildId || !isAuthenticated}
            title={
              !buildId
                ? 'Save the build first'
                : !isAuthenticated
                  ? 'Sign in to share'
                  : ''
            }
            className="flex items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary transition hover:bg-surface-50 disabled:cursor-not-allowed disabled:bg-surface-50 disabled:text-text-secondary"
          >
            <Share2 className="h-4 w-4" />
            Share
          </button>
        </div>

        <button
          type="button"
          onClick={() => setConfirmClear(true)}
          disabled={filledCount === 0}
          className="mt-1 flex items-center justify-center gap-2 rounded-md border border-transparent bg-surface-100 px-3 py-2 text-xs font-semibold text-text-secondary transition hover:border-danger/40 hover:text-danger-700 disabled:cursor-not-allowed disabled:opacity-60"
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