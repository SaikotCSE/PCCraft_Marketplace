// SlotCard.jsx — one of the 11 PC Builder slots.
//
// Two visual states (spec §2.10 frontend sub-spec lines 3016-3030):
//
//   * EMPTY   — dashed accent border, soft tinted background, glowing
//              category icon, "+ Select [label]" CTA. Required slots
//              carry a red star chip.
//
//   * FILLED  — solid filled card with a gradient accent stripe, 64×64
//              product thumbnail, name (1-line clamp), brand, and
//              effective price. Top-right `×` button clears the slot.
//
// Click opens `ComponentSelectModal` to either pick a component (empty)
// or swap the current one (filled). The `×` button is the only way to
// clear a slot from this card — the page-level CTA is `clearAll`.

import { AlertCircle, Plus, X } from 'lucide-react';

import { categoryLook } from '@utils/categoryLooks';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';

/** The same icon that stands for the slot's category in the shop. */
const SlotIcon = ({ slot, className }) => {
  const { icon: Icon } = categoryLook(slot.categorySlug);
  return <Icon className={className} aria-hidden="true" />;
};

// Per-category accent palette — gives each slot a recognisable color
// across the grid so the user can scan and find the right card quickly.
const SLOT_ACCENT = {
  CPU:     { tint: 'from-indigo-500/15 to-indigo-500/0',     text: 'text-indigo-600',    chip: 'bg-indigo-500/12 text-indigo-700',     border: 'border-indigo-500/40', glow: 'shadow-indigo-500/20', dot: 'bg-indigo-500' },
  MOBO:    { tint: 'from-violet-500/15 to-violet-500/0',     text: 'text-violet-600',    chip: 'bg-violet-500/12 text-violet-700',     border: 'border-violet-500/40', glow: 'shadow-violet-500/20', dot: 'bg-violet-500' },
  RAM_1:   { tint: 'from-sky-500/15 to-sky-500/0',           text: 'text-sky-600',       chip: 'bg-sky-500/12 text-sky-700',           border: 'border-sky-500/40',    glow: 'shadow-sky-500/20',    dot: 'bg-sky-500' },
  RAM_2:   { tint: 'from-sky-500/15 to-sky-500/0',           text: 'text-sky-600',       chip: 'bg-sky-500/12 text-sky-700',           border: 'border-sky-500/40',    glow: 'shadow-sky-500/20',    dot: 'bg-sky-500' },
  GPU:     { tint: 'from-emerald-500/15 to-emerald-500/0',   text: 'text-emerald-700',   chip: 'bg-emerald-500/12 text-emerald-700',   border: 'border-emerald-500/40',glow: 'shadow-emerald-500/20',dot: 'bg-emerald-500' },
  PSU:     { tint: 'from-amber-500/15 to-amber-500/0',       text: 'text-amber-700',     chip: 'bg-amber-500/12 text-amber-700',       border: 'border-amber-500/40',  glow: 'shadow-amber-500/20',  dot: 'bg-amber-500' },
  CASE:    { tint: 'from-slate-500/15 to-slate-500/0',       text: 'text-slate-600',     chip: 'bg-slate-500/12 text-slate-700',       border: 'border-slate-500/40',  glow: 'shadow-slate-500/20',  dot: 'bg-slate-500' },
  COOLER:  { tint: 'from-cyan-500/15 to-cyan-500/0',         text: 'text-cyan-600',      chip: 'bg-cyan-500/12 text-cyan-700',         border: 'border-cyan-500/40',   glow: 'shadow-cyan-500/20',   dot: 'bg-cyan-500' },
  SSD_1:   { tint: 'from-fuchsia-500/15 to-fuchsia-500/0',   text: 'text-fuchsia-600',   chip: 'bg-fuchsia-500/12 text-fuchsia-700',   border: 'border-fuchsia-500/40',glow: 'shadow-fuchsia-500/20',dot: 'bg-fuchsia-500' },
  SSD_2:   { tint: 'from-fuchsia-500/15 to-fuchsia-500/0',   text: 'text-fuchsia-600',   chip: 'bg-fuchsia-500/12 text-fuchsia-700',   border: 'border-fuchsia-500/40',glow: 'shadow-fuchsia-500/20',dot: 'bg-fuchsia-500' },
  HDD:     { tint: 'from-rose-500/15 to-rose-500/0',         text: 'text-rose-600',      chip: 'bg-rose-500/12 text-rose-700',         border: 'border-rose-500/40',   glow: 'shadow-rose-500/20',   dot: 'bg-rose-500' },
};

/**
 * @param {object} props
 * @param {import('@utils/pcSlots').SLOTS[number]} props.slot
 *   Slot descriptor from `SLOTS` (pcSlots.js).
 * @param {object|null} [props.product]
 *   Filled product from the backend (ProductListSerializer shape). Null
 *   when the slot is empty.
 * @param {() => void} props.onSelect
 *   Open `ComponentSelectModal` — called for both empty + filled (swap).
 * @param {() => void} props.onClear
 *   Remove the product from the slot. Only rendered when filled.
 * @param {boolean} [props.readOnly]
 *   Hide clear + select handlers (used by SharedBuildPage).
 * @param {string} [props.className]
 */
const SlotCard = ({
  slot,
  product,
  onSelect,
  onClear,
  readOnly = false,
  className = '',
  style,
}) => {
  const isFilled = Boolean(product?.id);
  const price = product?.effective_price ?? null;
  const accent = SLOT_ACCENT[slot.key] || SLOT_ACCENT.CPU;

  if (!isFilled && readOnly) {
    return (
      <div
        className={cn(
          'flex w-full items-center gap-3 rounded-2xl border border-dashed border-surface-300 bg-surface-50 p-4 text-sm text-text-secondary',
          className,
        )}
      >
        <SlotIcon slot={slot} className="h-6 w-6" />
        {slot.label}: not chosen
      </div>
    );
  }

  if (!isFilled) {
    return (
      <button
        type="button"
        onClick={() => onSelect?.(slot)}
        style={style}
        className={cn(
          'pccraft-slot group relative flex w-full items-center gap-3 overflow-hidden rounded-2xl border-2 border-dashed bg-surface-50 p-4 text-left transition-all duration-200',
          accent.border,
          'hover:scale-[1.01] hover:border-solid hover:bg-surface hover:shadow-lg',
          accent.glow,
          'focus:outline-none focus:ring-2 focus:ring-accent-500 focus:ring-offset-2 focus:ring-offset-surface-200',
          className,
        )}
      >
        {/* Decorative category-tinted gradient corner */}
        <div
          className={cn(
            'pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br opacity-60 blur-xl transition-opacity group-hover:opacity-100',
            accent.tint,
          )}
          aria-hidden="true"
        />

        <div
          className={cn(
            'relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br shadow-sm transition-transform group-hover:scale-105',
            accent.tint,
          )}
        >
          <SlotIcon slot={slot} className={cn('h-6 w-6', accent.text)} />
        </div>

        <div className="relative min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-heading text-sm font-semibold text-text-primary">
              {slot.label}
            </span>
            {slot.required && (
              <span
                className="inline-flex items-center gap-0.5 rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-danger-700"
                aria-label="required"
                title="Required slot"
              >
                <AlertCircle className="h-2.5 w-2.5" />
                Required
              </span>
            )}
          </div>
          <div className="mt-0.5 inline-flex items-center gap-1 text-sm font-semibold text-accent-500">
            <Plus className="h-3.5 w-3.5" />
            Select {slot.label}
          </div>
        </div>

        {/* Tiny category dot in the corner */}
        <span
          className={cn('absolute right-3 top-3 h-1.5 w-1.5 rounded-full', accent.dot)}
          aria-hidden="true"
        />
      </button>
    );
  }

  // ----- filled -----
  const thumbnail = product.primary_image;
  const brandName = product.brand?.name;

  const content = (
    <>
      {thumbnail ? (
        <img
          src={thumbnail}
          alt=""
          className="h-16 w-16 shrink-0 rounded-xl object-cover ring-1 ring-surface-300"
          loading="lazy"
        />
      ) : (
        <span
          className={cn(
            'flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br',
            accent.tint,
          )}
        >
          <SlotIcon slot={slot} className={cn('h-7 w-7', accent.text)} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          {!readOnly && <span className="sr-only">Change</span>}
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
              accent.chip,
            )}
          >
            <span className={cn('h-1 w-1 rounded-full', accent.dot)} />
            {slot.label}
          </span>
          {slot.required && (
            <span className="text-[10px] font-bold uppercase tracking-wide text-text-secondary">
              Required
            </span>
          )}
        </span>
        <span className="mt-1 line-clamp-1 font-heading text-sm font-semibold text-text-primary">
          {product.name || 'Unnamed product'}
        </span>
        <span className="mt-1 flex items-center gap-2">
          {price !== null && (
            <span className="font-heading text-sm font-bold text-accent-600">
              {formatPrice(price)}
            </span>
          )}
          {brandName && (
            <span className="line-clamp-1 text-[11px] uppercase tracking-wide text-text-secondary">
              • {brandName}
            </span>
          )}
        </span>
      </span>
    </>
  );
  const row = 'flex w-full items-center gap-3 p-3.5 text-left';

  return (
    <div
      style={style}
      className={cn(
        'pccraft-slot group relative overflow-hidden rounded-2xl border bg-surface-50 shadow-sm transition-all duration-200',
        !readOnly && 'hover:-translate-y-0.5 hover:shadow-md',
        accent.border,
        className,
      )}
    >
      {/* Left edge accent stripe */}
      <div
        className={cn(
          'absolute left-0 top-0 h-full w-1 bg-gradient-to-b',
          accent.tint,
        )}
        aria-hidden="true"
      />

      {readOnly ? (
        <div className={row}>{content}</div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => onSelect?.(slot)}
            className={cn(
              row,
              'rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500',
            )}
          >
            {content}
          </button>
          <button
            type="button"
            onClick={() => onClear?.(slot)}
            aria-label={`Remove ${slot.label}`}
            className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-surface-200/80 text-text-secondary opacity-0 transition group-hover:opacity-100 hover:bg-danger-700 hover:text-white focus:opacity-100 pointer-coarse:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
};

export default SlotCard;
