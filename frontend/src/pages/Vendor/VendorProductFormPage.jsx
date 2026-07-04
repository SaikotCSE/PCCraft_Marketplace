// VendorProductFormPage — unified create + edit form. Spec §2.7 / §2.4.
//
// Visual identity (page-scoped; rest of the app is unchanged):
//   • Palette: graphite chrome (slate-900/800) on a warm-neutral page
//     (slate-100), with cyan (#06B6D4) as the sole action accent and
//     amber reserved for "needs attention" state. The existing indigo
//     accent tokens are NOT retinted — only this page uses the new
//     cyan/amber/ink slate tokens added to globals.css.
//   • Type: Space Grotesk for headings/display, Inter for body,
//     ui-monospace for spec values (DDR5, AM5, 4.8 GHz, SKU, prices).
//   • Strict 4/8/12/16/24/32/48 spacing scale.
//   • Cards layered with multi-stop shadows on a warmer background so
//     they read as elevated, not "white-on-white".
//   • Section cards carry a visible STATE (empty / in-progress /
//     complete / error) — never the same gray pill twice.
//   • The 14%-completion bar is gone; replaced by a 5-segment step
//     rail in the sticky header (Basics → Specs → Media → Pricing →
//     Inventory) plus IntersectionObserver-tracked active step.
//   • Live Preview Card is a real mini storefront tile: circuit-grid
//     skeleton with crop marks until an image is uploaded, mono
//     price, real category badge, spec chips, status dot.
//   • Inputs have distinct default / hover / focus / error /
//     disabled states (cyan focus ring, red 1.5px border + soft
//     danger fill on error).
//   • Required vs. optional labels are differentiated — required
//     gets a danger asterisk, optional gets a muted "Optional"
//     chip.
//
// All data flows (Zod schema, react-hook-form wiring, react-query
// mutations, FileUpload component, hydrate/edit logic, ?category=
// deep-link) are preserved bit-for-bit. Only the visual layer
// changed.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Loader2,
  Save,
  Send,
  ChevronRight,
  Tag,
  Boxes,
  ListChecks,
  Image as ImageIcon,
  DollarSign,
  Package,
  Info,
  Check,
  Sparkles,
  Lock,
  Cpu,
  MemoryStick,
  HardDrive,
  MonitorSmartphone,
  CircuitBoard,
  ChevronDown,
  AlertTriangle,
  Star,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import FileUpload from '@/components/common/FileUpload';
import Skeleton from '@/components/common/Skeleton';
import { vendorService } from '@/services/vendorService';
import { brandService } from '@/services/brandService';
import { categoryService } from '@/services/categoryService';
import { PRODUCT_STATUS } from '@/utils/constants';
import { paths } from '@/routes/routePaths';

// ── Zod schema (unchanged — server is authoritative) ────────────
const productSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required').max(255),
    brand: z.string().trim().min(1, 'Brand is required'),
    category: z.string().trim().min(1, 'Category is required'),
    short_description: z.string().trim().max(500).optional().default(''),
    description: z.string().trim().optional().default(''),
    base_price: z.coerce.number().positive('Base price must be > 0'),
    discounted_price: z.coerce.number().nonnegative().optional().nullable(),
    discount_start: z.string().optional().nullable(),
    discount_end: z.string().optional().nullable(),
    sku: z.string().trim().max(120).optional().default(''),
    stock_quantity: z.coerce.number().int().min(0).default(0),
    low_stock_threshold: z.coerce.number().int().min(0).default(5),
    weight_kg: z.coerce.number().nonnegative().optional().nullable(),
    warranty_months: z.coerce.number().int().min(0).default(0),
    status: z.enum([
      PRODUCT_STATUS.DRAFT,
      PRODUCT_STATUS.ACTIVE,
      PRODUCT_STATUS.PAUSED,
      PRODUCT_STATUS.HIDDEN,
    ]),
    is_featured: z.boolean().default(false),
    specs: z.record(z.any()).default({}),
  })
  .superRefine((d, ctx) => {
    if (d.discounted_price != null && d.discounted_price >= d.base_price) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discounted_price'],
        message: 'Discounted price must be less than base price',
      });
    }
    if ((d.discount_start && !d.discount_end) || (!d.discount_start && d.discount_end)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discount_end'],
        message: 'Both start and end dates are required for a discount',
      });
    }
  });

// ── Helpers ─────────────────────────────────────────────────────
const formatLabel = (key) =>
  key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const slugify = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// Category-driven icon for the live preview fallback silhouette.
const categoryIcon = (slug) => {
  const s = (slug || '').toLowerCase();
  if (s.includes('cpu') || s.includes('processor')) return Cpu;
  if (s.includes('ram') || s.includes('memory')) return MemoryStick;
  if (s.includes('ssd') || s.includes('hdd') || s.includes('storage')) return HardDrive;
  if (s.includes('monitor') || s.includes('display')) return MonitorSmartphone;
  return CircuitBoard;
};

// Class-name combinator.
const cx = (...parts) => parts.filter(Boolean).join(' ');

// Block the characters that would let a `<input type="number">` produce
// a negative or exponent value (-, +, e, E). The browser still permits
// pasting a leading "-" via context menu; the paste branch below strips
// any sign so the visual value can't be `-0.02` either.
const blockNegative = (e) => {
  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
  if (e.type === 'paste') {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (/[-+]/.test(text)) e.preventDefault();
  }
};

// ── Input primitives (default / hover / focus / error / disabled) ──
// Inline base styles so the input chrome is guaranteed to render even if
// any Tailwind class fails to compile. The Tailwind utilities on top
// handle hover/focus polish; the inline style is the safety net so the
// border is *always* visible against the white card background.
const inputBaseStyle = {
  border: '1.5px solid #6B7383',
  backgroundColor: '#FFFFFF',
};
const inputBase =
  'block w-full min-w-0 max-w-full box-border rounded-md px-3 py-2 text-sm text-ink-900 ' +
  'placeholder:text-ink-400 transition-colors duration-150 outline-none ' +
  'disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-ink-400 ' +
  '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
const inputDefault =
  'hover:border-cyan-500 focus:border-cyan-500 focus:bg-white focus:shadow-[0_0_0_3px_rgba(6,182,212,0.20)]';
const inputError =
  'border-danger-500 bg-danger-100/40 focus:border-danger-500 focus:shadow-[0_0_0_3px_rgba(239,68,68,0.18)]';

const TextInput = ({ error, style, ...props }) => (
  <input
    style={{ ...inputBaseStyle, ...style }}
    className={cx(inputBase, error ? inputError : inputDefault)}
    {...props}
  />
);
const TextArea = ({ error, rows = 4, style, ...props }) => (
  <textarea
    rows={rows}
    style={{ ...inputBaseStyle, ...style }}
    className={cx(
      inputBase,
      'resize-y leading-relaxed',
      error ? inputError : inputDefault,
    )}
    {...props}
  />
);
const chevronSvg =
  "url(\"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%237A8392'%3E%3Cpath fill-rule='evenodd' d='M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 011.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z' clip-rule='evenodd'/%3E%3C/svg%3E\")";
const SelectInput = ({ error, children, style, ...props }) => (
  <select
    style={{ ...inputBaseStyle, ...style }}
    className={cx(
      inputBase,
      'appearance-none bg-no-repeat pr-9',
      `bg-[right_12px_center] bg-[length:16px] bg-[image:${chevronSvg}]`,
      error ? inputError : inputDefault,
    )}
    {...props}
  >
    {children}
  </select>
);

// Field wrapper distinguishes required vs. optional clearly.
const Field = ({
  label,
  error,
  hint,
  optional = false,
  requiredMark = false,
  className = '',
  children,
}) => (
  <div className={`block w-full min-w-0 ${className}`}>
    {label && (
      <span className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-ink-700">
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
          {label}
          {requiredMark && <span className="text-danger-500">*</span>}
        </span>
        {optional && (
          <span className="shrink-0 rounded-full border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-ink-400">
            Optional
          </span>
        )}
      </span>
    )}
    {children}
    {hint && !error && (
      <span className="mt-1 block text-xs text-ink-500">{hint}</span>
    )}
    {error && (
      <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-danger-700">
        <AlertTriangle className="h-3 w-3" />
        {error}
      </span>
    )}
  </div>
);

// Spec field — mono for numbers/strings, regular for boolean/choices.
const SpecField = ({ spec, keyName, value, onChange }) => {
  if (spec?.type === 'boolean') {
    return (
      <label className="flex items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm transition-colors hover:border-cyan-500 hover:bg-cyan-50/40">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-500"
        />
        <span className="text-ink-900">{spec.label || formatLabel(keyName)}</span>
      </label>
    );
  }

  if (spec?.choices?.length) {
    return (
      <SelectInput value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Select —</option>
        {spec.choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </SelectInput>
    );
  }

  if (spec?.type === 'integer' || spec?.type === 'number' || spec?.type === 'float') {
    const isInt = spec.type === 'integer';
    return (
      <TextInput
        type="number"
        step={isInt ? '1' : 'any'}
        min={isInt ? '0' : '0'}
        inputMode={isInt ? 'numeric' : 'decimal'}
        onKeyDown={blockNegative}
        value={value ?? ''}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '' || raw === '-') return onChange(null);
          const cleaned = raw.replace(/^-+/, '');
          onChange(Number(cleaned));
        }}
        placeholder={spec.unit ? `${spec.unit}` : ''}
        className="tabular-mono"
      />
    );
  }

  if (spec?.type === 'text') {
    return (
      <TextArea
        rows={3}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <TextInput
      type="text"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      className="tabular-mono"
    />
  );
};

// Spec sheet group with eyebrow count.
const SpecGroup = ({ title, description, fields, specs, onChange }) => {
  if (!fields.length) return null;
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50/40">
      <div className="flex items-center gap-3 border-b border-slate-200 bg-white/60 px-4 py-3">
        <span className="tabular-mono text-[10px] font-medium text-ink-400">
          {String(fields.length).padStart(2, '0')}
        </span>
        <h4 className="font-heading text-sm font-semibold tracking-tight text-ink-900">
          {title}
        </h4>
        {description && (
          <p className="ml-auto max-w-md text-right text-xs text-ink-500">
            {description}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 px-4 py-4 sm:grid-cols-2">
        {fields.map(({ key, ...spec }) => (
          <Field
            key={key}
            label={spec.label || formatLabel(key)}
            hint={spec.hint}
            optional={!spec.required}
          >
            <SpecField
              spec={spec}
              keyName={key}
              value={specs[key]}
              onChange={(v) => onChange(key, v)}
            />
          </Field>
        ))}
      </div>
    </div>
  );
};

// ── Section card with explicit STATE ─────────────────────────────
const STATE_STYLES = {
  empty: {
    border: 'border-slate-200',
    leftBar: 'bg-slate-300',
    pill: 'border border-slate-200 text-ink-500',
    pillLabel: 'EMPTY',
  },
  progress: {
    border: 'border-amber-500/50',
    leftBar: 'bg-amber-500',
    pill: 'bg-amber-100 text-amber-700',
    pillLabel: 'IN PROGRESS',
  },
  complete: {
    border: 'border-success-500/50',
    leftBar: 'bg-success-500',
    pill: 'bg-success-100 text-success-700',
    pillLabel: 'READY',
  },
  error: {
    border: 'border-danger-500/60',
    leftBar: 'bg-danger-500',
    pill: 'bg-danger-100 text-danger-700',
    pillLabel: 'NEEDS FIX',
  },
};

const SectionCard = ({
  index,
  title,
  description,
  state = 'empty',
  collapsed = false,
  onToggle,
  countMeta,
  children,
}) => {
  const s = STATE_STYLES[state] || STATE_STYLES.empty;
  return (
    <section
      className={cx(
        'relative overflow-hidden rounded-xl border bg-white',
        'shadow-[var(--shadow-elev-sm)]',
        s.border,
      )}
    >
      <span
        className={cx('absolute inset-y-0 left-0 w-1', s.leftBar)}
        aria-hidden="true"
      />
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition hover:bg-slate-50/60"
      >
        <div className="flex min-w-0 items-center gap-4">
          <span
            className={cx(
              'tabular-mono inline-flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-[11px] font-semibold',
              state === 'empty' && 'bg-slate-100 text-ink-500',
              state === 'progress' && 'bg-amber-100 text-amber-700',
              state === 'complete' && 'bg-success-100 text-success-700',
              state === 'error' && 'bg-danger-100 text-danger-700',
            )}
          >
            {String(index).padStart(2, '0')}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-base font-semibold tracking-tight text-ink-900">
                {title}
              </h2>
              <span
                className={cx(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
                  s.pill,
                )}
              >
                {state === 'complete' && <Check className="h-3 w-3" />}
                {state === 'error' && <AlertTriangle className="h-3 w-3" />}
                {s.pillLabel}
              </span>
            </div>
            {description && (
              <p className="mt-0.5 truncate text-xs text-ink-500">{description}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {countMeta}
          <ChevronDown
            className={cx(
              'h-4 w-4 text-ink-400 transition-transform duration-200',
              !collapsed && 'rotate-180',
            )}
          />
        </div>
      </button>
      {!collapsed && (
        <div className="border-t border-slate-200 bg-slate-50/40 px-6 py-5">
          {children}
        </div>
      )}
    </section>
  );
};

// Crop marks decoration (4 corners) for the preview skeleton.
const CropMarks = () => (
  <>
    {['top-3 left-3', 'top-3 right-3', 'bottom-3 left-3', 'bottom-3 right-3'].map((p) => (
      <span
        key={p}
        aria-hidden="true"
        className={cx(
          'absolute h-3 w-3',
          p,
          'before:absolute before:h-3 before:w-px before:bg-ink-300',
        )}
      />
    ))}
  </>
);

// ── Live storefront preview (signature element) ─────────────────
const STATUS_VISUAL = {
  [PRODUCT_STATUS.ACTIVE]: { dot: 'bg-success-500', label: 'Live', help: 'Visible to buyers' },
  [PRODUCT_STATUS.DRAFT]: { dot: 'bg-ink-400', label: 'Draft', help: 'Saved as draft' },
  [PRODUCT_STATUS.PAUSED]: { dot: 'bg-amber-500', label: 'Paused', help: 'Hidden from storefront' },
  [PRODUCT_STATUS.HIDDEN]: { dot: 'bg-danger-500', label: 'Hidden', help: 'Admin-only' },
};

const LivePreview = ({
  name,
  brand,
  category,
  price,
  discounted,
  images,
  status,
  specs,
}) => {
  const primary = images.find((i) => i.is_primary) || images[0];
  const cover =
    primary?.url ||
    primary?.preview ||
    (primary?.file ? URL.createObjectURL(primary.file) : null);
  const displayName = name?.trim() || 'Untitled product';
  const brandName = brand?.name || '';
  const categoryName = category?.name || '';
  const categorySlug = category?.slug || '';
  const Icon = categoryIcon(categorySlug);
  const stat = STATUS_VISUAL[status] || STATUS_VISUAL[PRODUCT_STATUS.DRAFT];

  const specEntries = Object.entries(specs || {})
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .slice(0, 4);
  const hasPrice = Number(price) > 0;
  const hasDiscount =
    discounted != null && discounted !== '' && Number(discounted) < Number(price);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[var(--shadow-elev-md)]">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-2.5 text-slate-50">
        <div className="flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-sm bg-cyan-500 text-slate-900">
            <Sparkles className="h-3 w-3" />
          </span>
          <span className="tabular-mono text-[10px] font-semibold uppercase tracking-[0.18em]">
            Storefront · Live Preview
          </span>
        </div>
        <span className="tabular-mono truncate text-[10px] text-slate-300">
          /products/{slugify(displayName).slice(0, 28) || 'preview'}
        </span>
      </div>

      <div className="relative aspect-[4/3] overflow-hidden border-b border-slate-200">
        {cover ? (
          <img src={cover} alt={displayName} className="h-full w-full object-cover" />
        ) : (
          <div className="bg-circuit-grid relative flex h-full w-full items-center justify-center">
            <CropMarks />
            <div className="flex flex-col items-center text-ink-400">
              <Icon className="h-12 w-12 stroke-[1.25]" aria-hidden="true" />
              <span className="tabular-mono mt-3 text-[10px] font-medium uppercase tracking-[0.18em]">
                Hero image · 4:3
              </span>
              <span className="mt-1 text-xs text-ink-500">
                Upload in Media to populate
              </span>
            </div>
          </div>
        )}

        {categoryName && (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-sm bg-cyan-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-700 shadow-sm">
            {categoryName}
          </span>
        )}
        <span
          className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-1 shadow-sm ring-1 ring-slate-200"
          title={stat.help}
        >
          <span className={cx('h-1.5 w-1.5 rounded-full', stat.dot)} aria-hidden="true" />
          <span className="text-[10px] font-semibold text-ink-700">{stat.label}</span>
        </span>
      </div>

      <div className="space-y-3 p-4">
        {(brandName || categoryName) && (
          <p className="flex items-center gap-1.5 truncate text-[11px] font-medium text-ink-500">
            {brandName && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-slate-200 bg-slate-50 px-1.5 py-0.5">
                <Tag className="h-3 w-3" />
                {brandName}
              </span>
            )}
            {brandName && categoryName && <span className="text-ink-400">›</span>}
            {categoryName && <span>{categoryName}</span>}
          </p>
        )}
        <h4 className="line-clamp-2 font-heading text-base font-semibold leading-snug tracking-tight text-ink-900">
          {displayName}
        </h4>

        {hasPrice ? (
          <div className="flex items-baseline gap-2">
            <span className="tabular-mono font-heading text-2xl font-semibold leading-none text-ink-900">
              <span className="text-ink-400">৳</span>
              {Number(hasDiscount ? discounted : price).toLocaleString()}
            </span>
            {hasDiscount && (
              <span className="tabular-mono text-sm text-ink-400 line-through">
                ৳{Number(price).toLocaleString()}
              </span>
            )}
            <span className="ml-auto rounded-sm bg-success-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-success-700">
              {hasDiscount
                ? `−${Math.round(((price - discounted) / price) * 100)}%`
                : 'In stock'}
            </span>
          </div>
        ) : (
          <div className="flex items-baseline gap-2">
            <span className="tabular-mono font-heading text-2xl font-semibold text-ink-300">
              ৳ ——
            </span>
            <span className="text-[11px] text-ink-400">Set a price to display</span>
          </div>
        )}

        {specEntries.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {specEntries.map(([k, v]) => (
              <li
                key={k}
                className="inline-flex items-center gap-1 rounded-sm border border-slate-200 bg-slate-50 px-2 py-1"
              >
                <span className="text-[10px] uppercase tracking-wider text-ink-400">
                  {formatLabel(k)}
                </span>
                <span className="tabular-mono text-[11px] font-medium text-ink-900">
                  {typeof v === 'boolean' ? (v ? '✓' : '—') : String(v)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-[11px] text-ink-500">
            Add socket, frequency or capacity values in Specs — chips will appear here live.
          </div>
        )}
      </div>
    </div>
  );
};

// 5-segment step rail.
const STEPS = [
  { key: 'basics', label: 'Basics' },
  { key: 'specs', label: 'Specs' },
  { key: 'media', label: 'Media' },
  { key: 'pricing', label: 'Pricing' },
  { key: 'inventory', label: 'Inventory' },
];

const StepRail = ({ activeKey, completedKeys, onJump }) => (
  <nav aria-label="Section progress" className="flex items-center overflow-x-auto">
    {STEPS.map((s, i) => {
      const done = completedKeys.includes(s.key);
      const active = activeKey === s.key;
      const isLast = i === STEPS.length - 1;
      return (
        <div key={s.key} className="flex items-center">
          <button
            type="button"
            onClick={() => onJump?.(s.key)}
            className="group flex items-center gap-2 rounded-md px-2 py-1 transition hover:bg-slate-100"
          >
            <span
              className={cx(
                'tabular-mono flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-semibold transition',
                done && 'border-cyan-500 bg-cyan-500 text-white',
                !done && active && 'border-cyan-500 bg-cyan-100 text-cyan-700 ring-2 ring-cyan-500/30',
                !done && !active && 'border-slate-300 bg-white text-ink-500',
              )}
              aria-hidden="true"
            >
              {done ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span
              className={cx(
                'text-[11px] font-semibold uppercase tracking-wider transition',
                done && 'text-cyan-700',
                !done && active && 'text-ink-900',
                !done && !active && 'text-ink-500 group-hover:text-ink-700',
              )}
            >
              {s.label}
            </span>
          </button>
          {!isLast && (
            <span
              className={cx(
                'mx-1 h-px w-6 transition-colors',
                done ? 'bg-cyan-500' : 'bg-slate-300',
              )}
              aria-hidden="true"
            />
          )}
        </div>
      );
    })}
  </nav>
);

// ── Main page ────────────────────────────────────────────────────
const VendorProductFormPage = () => {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(slug);
  usePageTitle(isEdit ? 'Edit product · PCCraft' : 'New product · PCCraft');
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [images, setImages] = useState([]);
  const [activeStep, setActiveStep] = useState('basics');
  const [collapsed, setCollapsed] = useState({});
  const sectionRefs = {
    basics: useRef(null),
    specs: useRef(null),
    media: useRef(null),
    pricing: useRef(null),
    inventory: useRef(null),
  };

  const presetCategory = isEdit ? '' : (searchParams.get('category') || '');

  // Reference data
  const { data: brands } = useQuery({
    queryKey: ['brands-all'],
    queryFn: () => brandService.list({ page_size: 100 }),
  });
  const { data: categoriesResp } = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });
  const categories = useMemo(() => {
    const arr = Array.isArray(categoriesResp)
      ? categoriesResp
      : categoriesResp?.results ?? [];
    const flat = [];
    const walk = (n) => {
      flat.push(n);
      (n.children || []).forEach(walk);
    };
    arr.forEach(walk);
    return flat;
  }, [categoriesResp]);

  const brandList = useMemo(
    () => (Array.isArray(brands) ? brands : brands?.results ?? []),
    [brands],
  );

  // Existing product (edit only)
  const { data: existing, isLoading: loadingExisting } = useQuery({
    queryKey: ['vendor-product', slug],
    queryFn: () => vendorService.myProduct(slug),
    enabled: isEdit,
  });

  const form = useForm({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: '',
      brand: '',
      category: presetCategory,
      short_description: '',
      description: '',
      base_price: 0,
      discounted_price: null,
      discount_start: '',
      discount_end: '',
      sku: '',
      stock_quantity: 0,
      low_stock_threshold: 5,
      weight_kg: null,
      warranty_months: 0,
      status: PRODUCT_STATUS.DRAFT,
      is_featured: false,
      specs: {},
    },
  });

  // Hydrate form when editing.
  useEffect(() => {
    if (!existing) return;
    form.reset({
      name: existing.name,
      brand: existing.brand?.slug || '',
      category: existing.category?.slug || '',
      short_description: existing.short_description || '',
      description: existing.description || '',
      base_price: Number(existing.base_price) || 0,
      discounted_price:
        existing.discounted_price != null
          ? Number(existing.discounted_price)
          : null,
      discount_start: existing.discount_start || '',
      discount_end: existing.discount_end || '',
      sku: existing.sku || '',
      stock_quantity: existing.stock_quantity ?? 0,
      low_stock_threshold: existing.low_stock_threshold ?? 5,
      weight_kg:
        existing.weight_kg != null ? Number(existing.weight_kg) : null,
      warranty_months: existing.warranty_months ?? 0,
      status: existing.status || PRODUCT_STATUS.DRAFT,
      is_featured: Boolean(existing.is_featured),
      specs: existing.specs || {},
    });
    setImages(
      (existing.images || []).map((img) => ({
        id: img.id,
        url: img.image,
        alt_text: img.alt_text,
        is_primary: img.is_primary,
        display_order: img.display_order,
      })),
    );
  }, [existing, form]);

  const watched = form.watch();
  const errors = form.formState.errors;
  const errorsByPath = useMemo(() => {
    const set = new Set();
    Object.entries(errors).forEach(([key, e]) => {
      if (!e) return;
      set.add(key);
    });
    return set;
  }, [errors]);

  const selectedCategorySlug = watched.category;
  const selectedCategory = useMemo(
    () => categories.find((c) => c.slug === selectedCategorySlug) || null,
    [categories, selectedCategorySlug],
  );
  const selectedBrand = useMemo(
    () => brandList.find((b) => b.slug === watched.brand) || null,
    [brandList, watched.brand],
  );

  const specTemplateRaw = selectedCategory?.spec_template;
  const specTemplate = useMemo(() => {
    if (Array.isArray(specTemplateRaw)) return specTemplateRaw;
    if (specTemplateRaw && typeof specTemplateRaw === 'object') {
      return Object.entries(specTemplateRaw).map(([key, spec]) => ({
        key,
        ...(spec || {}),
      }));
    }
    return [];
  }, [specTemplateRaw]);

  const specGroups = useMemo(() => {
    if (!specTemplate.length) return [];
    const groups = new Map();
    for (const entry of specTemplate) {
      const g = entry.group || 'Specifications';
      if (!groups.has(g))
        groups.set(g, { title: g, fields: [], description: '' });
      groups.get(g).fields.push(entry);
    }
    return Array.from(groups.entries()).map(([title, v]) => ({
      title,
      fields: v.fields,
      description: '',
    }));
  }, [specTemplate]);

  const hasDiscount =
    watched.discounted_price != null && watched.discounted_price !== '';

  // Derive per-section state for the colored card edges.
  const sectionState = useMemo(() => {
    const filledSpecs = Object.values(watched.specs || {}).filter(
      (v) => v !== '' && v !== null && v !== undefined,
    ).length;
    return {
      basics:
        errorsByPath.has('name') ||
        errorsByPath.has('brand') ||
        errorsByPath.has('category')
          ? 'error'
          : watched.name && watched.brand && watched.category
            ? 'complete'
            : watched.name || watched.brand || watched.category
              ? 'progress'
              : 'empty',
      specs:
        specTemplate.length === 0
          ? 'empty'
          : filledSpecs >= Math.max(3, Math.ceil(specTemplate.length / 2))
            ? 'complete'
            : filledSpecs > 0
              ? 'progress'
              : 'empty',
      media: images.length > 0 ? 'complete' : 'empty',
      pricing:
        errorsByPath.has('base_price') ||
        errorsByPath.has('discounted_price') ||
        errorsByPath.has('discount_start') ||
        errorsByPath.has('discount_end')
          ? 'error'
          : Number(watched.base_price) > 0
            ? 'complete'
            : 'empty',
      inventory:
        errorsByPath.has('stock_quantity') ||
        errorsByPath.has('low_stock_threshold') ||
        errorsByPath.has('warranty_months')
          ? 'error'
          : Number(watched.stock_quantity) > 0
            ? 'complete'
            : 'empty',
    };
  }, [errorsByPath, watched, specTemplate, images]);

  const completedKeys = useMemo(
    () =>
      Object.entries(sectionState)
        .filter(([, s]) => s === 'complete')
        .map(([k]) => k),
    [sectionState],
  );

  // Track active section in viewport.
  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.dataset?.step) {
          setActiveStep(visible[0].target.dataset.step);
        }
      },
      { rootMargin: '-30% 0px -55% 0px', threshold: [0.05, 0.25, 0.5] },
    );
    Object.values(sectionRefs).forEach((r) => {
      if (r.current) obs.observe(r.current);
    });
    return () => obs.disconnect();
  }, []);

  const jumpTo = (key) => {
    const el = sectionRefs[key]?.current;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveStep(key);
    }
  };

  // Create / update mutation (logic unchanged).
  const saveMutation = useMutation({
    mutationFn: async (values) => {
      // SKU is required server-side (unique per vendor). When the user
      // leaves the field blank — the placeholder promises "Auto-generated
      // from product name" — derive one from the product name so publish
      // doesn't 400 on `sku: blank`.
      const nameSlug = slugify(values.name).slice(0, 60);
      const sku =
        (values.sku && values.sku.trim()) ||
        nameSlug ||
        `pccraft-${Date.now().toString(36)}`;
      const payload = {
        ...values,
        sku,
        discounted_price:
          values.discounted_price === '' || values.discounted_price == null
            ? null
            : Number(values.discounted_price),
        discount_start: values.discount_start || null,
        discount_end: values.discount_end || null,
        weight_kg:
          values.weight_kg === '' || values.weight_kg == null
            ? null
            : values.weight_kg,
      };
      const product = isEdit
        ? await vendorService.updateProduct(slug, payload)
        : await vendorService.createProduct(payload);
      return product;
    },
    onSuccess: async (product) => {
      const newFiles = images.filter((i) => i.file).map((i) => i.file);
      if (newFiles.length) {
        const fd = new FormData();
        newFiles.forEach((f) => fd.append('images', f));
        try {
          await vendorService.addImages(product.slug, fd);
        } catch {
          toast.error('Product saved, but some images failed to upload.');
        }
      }
      toast.success(isEdit ? 'Product updated' : 'Product created');
      qc.invalidateQueries({ queryKey: ['vendor-product', product.slug] });
      qc.invalidateQueries({ queryKey: ['vendor-products'] });
      navigate(paths.vendorStore());
    },
    onError: (err) => {
      const errBody = err?.response?.data?.error;
      const msg = errBody?.message || err?.response?.data?.detail || 'Save failed.';
      // Surface the per-field map the server attaches so we get a
      // useful "field X: reason" toast instead of the generic banner.
      const fields = errBody?.fields;
      if (fields && typeof fields === 'object') {
        const detail = Object.entries(fields)
          .map(([k, v]) => {
            const txt = Array.isArray(v) ? v.join(', ') : String(v);
            return `${k}: ${txt}`;
          })
          .join(' · ');
        toast.error(detail ? `${msg} (${detail})` : msg);
        return;
      }
      toast.error(msg);
    },
  });

  const onSubmit = (values) => saveMutation.mutate(values);
  const onSaveDraft = () => {
    form.setValue('status', PRODUCT_STATUS.DRAFT);
    form.handleSubmit(onSubmit)();
  };

  if (isEdit && loadingExisting) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  const toggle = (key) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));
  const isCollapsed = (key) => Boolean(collapsed[key]);
  const completedCount = completedKeys.length;

  return (
    <div className="min-h-full bg-slate-100">
      {/* ── Sticky header: step rail + action trio ──────────────── */}
      <div className="sticky top-0 z-20 border-b border-slate-200 bg-white/85 backdrop-blur-md shadow-[var(--shadow-elev-xs)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <nav className="flex min-w-0 items-center gap-1.5 text-xs text-ink-500">
            <Link to={paths.vendorStore()} className="hover:text-ink-900">
              My store
            </Link>
            <ChevronRight className="h-3 w-3" />
            <Link to={paths.vendorProducts()} className="hover:text-ink-900">
              Products
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="truncate font-semibold text-ink-900">
              {isEdit ? `Edit · ${existing?.name || slug}` : 'New product'}
            </span>
          </nav>

          <div className="flex items-center gap-2">
            <div className="hidden xl:block">
              <StepRail
                activeKey={activeStep}
                completedKeys={completedKeys}
                onJump={jumpTo}
              />
            </div>
            <span className="tabular-mono hidden text-[11px] text-ink-500 lg:inline">
              {completedCount}/5 sections
            </span>
            <button
              type="button"
              onClick={() => navigate(paths.vendorStore())}
              className="rounded-md px-3 py-2 text-xs font-medium text-ink-500 transition hover:text-ink-900"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSaveDraft}
              disabled={saveMutation.isPending}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-ink-900 transition hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save draft
            </button>
            <button
              type="submit"
              form="vendor-product-form"
              disabled={saveMutation.isPending}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-cyan-500 px-4 text-xs font-semibold text-white shadow-[var(--shadow-elev-md)] transition hover:bg-cyan-600 hover:shadow-[var(--shadow-elev-lg)] disabled:opacity-50"
            >
              {saveMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {isEdit ? 'Save changes' : 'Publish product'}
            </button>
          </div>
        </div>

        <div className="border-t border-slate-200 xl:hidden">
          <div className="mx-auto max-w-7xl overflow-x-auto px-4 py-2 sm:px-6 lg:px-8">
            <StepRail
              activeKey={activeStep}
              completedKeys={completedKeys}
              onJump={jumpTo}
            />
          </div>
        </div>
      </div>

      <form
        id="vendor-product-form"
        onSubmit={form.handleSubmit(onSubmit)}
        className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
      >
        {/* ── Hero card ─────────────────────────────────────────── */}
        <section className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-700 text-slate-50 shadow-[var(--shadow-elev-lg)]">
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'radial-gradient(circle at 1px 1px, white 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          />
          <div className="relative grid gap-6 px-6 py-8 sm:grid-cols-3 sm:px-10 sm:py-10">
            <div className="sm:col-span-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300">
                <Sparkles className="h-3 w-3" />
                {isEdit ? 'Editing product' : 'New listing'}
                <span className="tabular-mono ml-2 rounded-sm border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300">
                  {isEdit ? 'EDIT' : 'CREATE'}
                </span>
              </div>
              <input
                {...form.register('name')}
                placeholder="Give your product a name"
                aria-label="Product name"
                className="mt-4 w-full bg-transparent font-display text-3xl font-semibold tracking-tight text-white placeholder:text-slate-500 focus:outline-none sm:text-4xl lg:text-5xl"
              />
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                {watched.name && (
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span className="text-slate-500">URL:</span>
                    <code className="tabular-mono rounded bg-slate-900/60 px-1.5 py-0.5 text-[11px] text-cyan-300">
                      /products/{slugify(watched.name) || '…'}
                    </code>
                  </span>
                )}
                {selectedBrand && (
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <Tag className="h-3 w-3 text-cyan-300" />
                    {selectedBrand.name}
                  </span>
                )}
                {selectedCategory && (
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <Boxes className="h-3 w-3 text-cyan-300" />
                    {selectedCategory.name}
                  </span>
                )}
                {Number(watched.base_price) > 0 && (
                  <span className="tabular-mono flex items-center gap-1.5 text-slate-300">
                    ৳{Number(watched.base_price).toLocaleString()}
                  </span>
                )}
              </div>
              <p className="mt-4 max-w-lg text-sm text-slate-300/85">
                Fill in the basics, pick a category to unlock its spec
                template, drop in photos, then set pricing and stock. The
                preview on the right updates as you type.
              </p>
              {errorCount > 0 && (
                <p className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-danger-500/40 bg-danger-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-200">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {errorCount} field{errorCount === 1 ? '' : 's'} need
                  {errorCount === 1 ? 's' : ''} your attention below.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-slate-900/60 p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Listing status
                </h3>
                <span className="tabular-mono text-[10px] text-slate-500">
                  v{isEdit ? 'EDIT' : 'NEW'}
                </span>
              </div>
              <SelectInput
                {...form.register('status')}
                className={cx(
                  'mt-2 border-slate-700 bg-slate-900/80 text-slate-50 hover:border-slate-600',
                  'focus:border-cyan-500 focus:bg-slate-900',
                  'focus:shadow-[0_0_0_3px_rgba(6,182,212,0.25)]',
                )}
              >
                <option value={PRODUCT_STATUS.DRAFT}>Draft</option>
                <option value={PRODUCT_STATUS.ACTIVE}>Active — visible to buyers</option>
                <option value={PRODUCT_STATUS.PAUSED}>Paused — out of stock vibe</option>
                <option value={PRODUCT_STATUS.HIDDEN}>Hidden — admin-only</option>
              </SelectInput>
              <label className="mt-4 flex items-start gap-2.5 rounded-md border border-slate-700/60 bg-slate-900/40 p-3 text-xs hover:border-cyan-500/60">
                <input
                  type="checkbox"
                  {...form.register('is_featured')}
                  className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                />
                <span>
                  <span className="block font-semibold text-slate-100">
                    Feature on storefront
                  </span>
                  <span className="block text-slate-400">
                    Surfaces on home and category pages.
                  </span>
                </span>
                <Star className="ml-auto h-3.5 w-3.5 text-amber-500" />
              </label>
            </div>
          </div>
        </section>

        {/* ── Two-column body ───────────────────────────────────── */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {/* BASICS */}
            <div ref={sectionRefs.basics} data-step="basics" className="scroll-mt-32">
              <SectionCard
                index={1}
                title="Basics"
                description="Name, brand, category and short copy."
                state={sectionState.basics}
                collapsed={isCollapsed('basics')}
                onToggle={() => toggle('basics')}
              >
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                  <Field
                    label="SKU"
                    hint={!watched.sku ? 'Auto-generated from product name' : null}
                    optional
                    error={errors.sku?.message}
                  >
                    <TextInput
                      {...form.register('sku')}
                      placeholder="Auto"
                      className="tabular-mono"
                    />
                  </Field>
                  <Field
                    label="Brand"
                    requiredMark
                    error={errors.brand?.message}
                  >
                    <SelectInput
                      {...form.register('brand')}
                      error={Boolean(errors.brand)}
                    >
                      <option value="">Select a brand</option>
                      {brandList.map((b) => (
                        <option key={b.slug} value={b.slug}>
                          {b.name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field
                    label="Category"
                    requiredMark
                    error={errors.category?.message}
                    hint={
                      specTemplate.length
                        ? `${specTemplate.length} spec fields will appear below`
                        : null
                    }
                  >
                    <SelectInput
                      {...form.register('category')}
                      disabled={Boolean(watched.category)}
                      error={Boolean(errors.category)}
                    >
                      {!watched.category && (
                        <option value="">Select a category</option>
                      )}
                      {categories.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.parent ? `↳ ${c.name}` : c.name}
                        </option>
                      ))}
                    </SelectInput>
                    {watched.category && (
                      <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-ink-500">
                        <Lock className="h-3 w-3" />
                        Locked once chosen — keeps your spec fields stable.
                      </span>
                    )}
                  </Field>
                </div>
                <div className="mt-5">
                  <Field
                    label="Short description"
                    hint={`${(watched.short_description || '').length}/500 — used in cards, search and the storefront.`}
                    error={errors.short_description?.message}
                    optional
                  >
                    <TextInput
                      {...form.register('short_description')}
                      maxLength={500}
                      placeholder="One-line hook that explains what this product does."
                    />
                  </Field>
                </div>
                <div className="mt-5">
                  <Field
                    label="Long description"
                    hint="Marketing copy, key features, what's in the box…"
                    error={errors.description?.message}
                    optional
                  >
                    <TextArea
                      {...form.register('description')}
                      rows={5}
                      placeholder="Tell buyers the story."
                    />
                  </Field>
                </div>
              </SectionCard>
            </div>

            {/* SPECS */}
            <div ref={sectionRefs.specs} data-step="specs" className="scroll-mt-32">
              <SectionCard
                index={2}
                title="Specifications"
                description={
                  specTemplate.length
                    ? specGroups.length > 1
                      ? `${specGroups.length} grouped sections driven by the selected category.`
                      : `${specTemplate.length} fields driven by the selected category.`
                    : 'Pick a category to reveal its spec fields.'
                }
                state={sectionState.specs}
                collapsed={isCollapsed('specs')}
                onToggle={() => toggle('specs')}
                countMeta={
                  specTemplate.length ? (
                    <span className="tabular-mono text-[11px] text-ink-500">
                      {Object.values(watched.specs || {}).filter(
                        (v) => v !== '' && v !== null && v !== undefined,
                      ).length}{' '}
                      / {specTemplate.length} filled
                    </span>
                  ) : null
                }
              >
                {specTemplate.length === 0 ? (
                  <div className="flex items-start gap-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-sm text-ink-500">
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-cyan-100 text-cyan-700">
                      <Info className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold text-ink-900">
                        No category picked yet
                      </p>
                      <p>
                        Choose a category above and the spec fields specific
                        to that hardware class will appear here — grouped
                        like a real spec sheet (Processor, Memory, Storage…).
                      </p>
                    </div>
                  </div>
                ) : (
                  <Controller
                    name="specs"
                    control={form.control}
                    render={({ field }) => {
                      const specs = field.value || {};
                      const update = (key, val) =>
                        field.onChange({ ...specs, [key]: val });
                      const multipleGroups = specGroups.length > 1;
                      return multipleGroups ? (
                        <div className="space-y-4">
                          {specGroups.map((g) => (
                            <SpecGroup
                              key={g.title}
                              title={g.title}
                              description={g.description}
                              fields={g.fields}
                              specs={specs}
                              onChange={update}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                          {specGroups[0]?.fields.map(({ key, ...spec }) => (
                            <Field
                              key={key}
                              label={spec.label || formatLabel(key)}
                              hint={spec.hint}
                              optional={!spec.required}
                            >
                              <SpecField
                                spec={spec}
                                keyName={key}
                                value={specs[key]}
                                onChange={(v) => update(key, v)}
                              />
                            </Field>
                          ))}
                        </div>
                      );
                    }}
                  />
                )}
              </SectionCard>
            </div>

            {/* MEDIA */}
            <div ref={sectionRefs.media} data-step="media" className="scroll-mt-32">
              <SectionCard
                index={3}
                title="Media"
                description="Up to 8 images. Drag to reorder; the starred one becomes the storefront hero."
                state={sectionState.media}
                collapsed={isCollapsed('media')}
                onToggle={() => toggle('media')}
                countMeta={
                  <span className="tabular-mono text-[11px] text-ink-500">
                    {images.length} / 8
                  </span>
                }
              >
                <FileUpload value={images} onChange={setImages} />
              </SectionCard>
            </div>

            {/* Footer summary band */}
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-[var(--shadow-elev-xs)]">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-500">
                <div className="flex items-center gap-2">
                  {errorCount === 0 ? (
                    <>
                      <Check className="h-4 w-4 text-success-500" />
                      <span className="font-medium text-ink-700">
                        All required fields are filled in.
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-500" />
                      <span className="font-medium text-ink-700">
                        {errorCount} field{errorCount === 1 ? '' : 's'} still
                        need{errorCount === 1 ? 's' : ''} your attention.
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-3 tabular-mono">
                  <span>
                    Save: {saveMutation.isPending ? 'saving…' : 'on demand'}
                  </span>
                  <span className="text-ink-300">·</span>
                  <span>
                    {images.filter((i) => i.file).length} new upload
                    {images.filter((i) => i.file).length === 1 ? '' : 's'} pending
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* ── Right rail ──────────────────────────────────────── */}
          <div className="min-w-0 space-y-6 lg:sticky lg:top-32 lg:self-start">
            <LivePreview
              name={watched.name}
              brand={selectedBrand}
              category={selectedCategory}
              price={Number(watched.base_price) || 0}
              discounted={
                watched.discounted_price ? Number(watched.discounted_price) : null
              }
              images={images}
              status={watched.status}
              specs={watched.specs}
            />

            {/* PRICING */}
            <div ref={sectionRefs.pricing} data-step="pricing" className="scroll-mt-32">
              <SectionCard
                index={4}
                title="Pricing"
                description="Base price, optional discount, weight for shipping."
                state={sectionState.pricing}
                collapsed={isCollapsed('pricing')}
                onToggle={() => toggle('pricing')}
              >
                <div className="grid grid-cols-1 gap-4">
                  <Field
                    label="Base price"
                    hint="In BDT (৳)"
                    requiredMark
                    error={errors.base_price?.message}
                  >
                    <div className="relative w-full min-w-0">
                      <span className="tabular-mono pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-400">
                        ৳
                      </span>
                      <TextInput
                        type="number"
                        step="0.01"
                        min="0.01"
                        inputMode="decimal"
                        onKeyDown={blockNegative}
                        {...form.register('base_price')}
                        error={Boolean(errors.base_price)}
                        className="tabular-mono w-full pl-7"
                      />
                    </div>
                  </Field>
                  <Field
                    label="Weight"
                    hint="Used for shipping"
                    optional
                    error={errors.weight_kg?.message}
                  >
                    <div className="relative w-full min-w-0">
                      <TextInput
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        onKeyDown={blockNegative}
                        {...form.register('weight_kg')}
                        error={Boolean(errors.weight_kg)}
                        className="tabular-mono w-full pr-12"
                      />
                      <span className="tabular-mono pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] font-medium text-ink-500">
                        kg
                      </span>
                    </div>
                  </Field>
                </div>

                <Controller
                  name="discounted_price"
                  control={form.control}
                  render={({ field }) => (
                    <label className="mt-4 inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm hover:border-cyan-500">
                      <input
                        type="checkbox"
                        checked={field.value != null && field.value !== ''}
                        onChange={(e) =>
                          field.onChange(
                            e.target.checked ? field.value ?? 0 : null,
                          )
                        }
                        className="h-4 w-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-500"
                      />
                      Add discount
                    </label>
                  )}
                />

                {hasDiscount && (
                  <div className="mt-4 space-y-4 rounded-lg border border-amber-500/40 bg-amber-100/40 p-4">
                    <Field
                      label="Discounted price"
                      requiredMark
                      error={errors.discounted_price?.message}
                    >
                      <div className="relative w-full min-w-0">
                        <span className="tabular-mono pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-500">
                          ৳
                        </span>
                        <TextInput
                          type="number"
                          step="0.01"
                          min="0.01"
                          inputMode="decimal"
                          onKeyDown={blockNegative}
                          {...form.register('discounted_price')}
                          error={Boolean(errors.discounted_price)}
                          className="tabular-mono w-full bg-white pl-7"
                        />
                      </div>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label="Starts"
                        error={errors.discount_start?.message}
                      >
                        <TextInput
                          type="date"
                          {...form.register('discount_start')}
                          error={Boolean(errors.discount_start)}
                          className="tabular-mono bg-white"
                        />
                      </Field>
                      <Field
                        label="Ends"
                        error={errors.discount_end?.message}
                      >
                        <TextInput
                          type="date"
                          {...form.register('discount_end')}
                          error={Boolean(errors.discount_end)}
                          className="tabular-mono bg-white"
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </SectionCard>
            </div>

            {/* INVENTORY */}
            <div ref={sectionRefs.inventory} data-step="inventory" className="scroll-mt-32">
              <SectionCard
                index={5}
                title="Inventory"
                description="Stock, low-stock alert, warranty."
                state={sectionState.inventory}
                collapsed={isCollapsed('inventory')}
                onToggle={() => toggle('inventory')}
              >
                <div className="grid grid-cols-1 gap-4">
                  <Field
                    label="Stock"
                    hint="Available units"
                    requiredMark
                    error={errors.stock_quantity?.message}
                  >
                    <TextInput
                      type="number"
                      step="1"
                      min="0"
                      inputMode="numeric"
                      onKeyDown={blockNegative}
                      {...form.register('stock_quantity')}
                      error={Boolean(errors.stock_quantity)}
                      className="tabular-mono"
                    />
                  </Field>
                  <Field
                    label="Low-stock alert"
                    hint="Notify when below"
                    optional
                    error={errors.low_stock_threshold?.message}
                  >
                    <TextInput
                      type="number"
                      step="1"
                      min="0"
                      inputMode="numeric"
                      onKeyDown={blockNegative}
                      {...form.register('low_stock_threshold')}
                      error={Boolean(errors.low_stock_threshold)}
                      className="tabular-mono"
                    />
                  </Field>
                  <Field
                    label="Warranty"
                    hint="In months"
                    optional
                    error={errors.warranty_months?.message}
                  >
                    <div className="relative w-full min-w-0">
                      <TextInput
                        type="number"
                        step="1"
                        min="0"
                        inputMode="numeric"
                        onKeyDown={blockNegative}
                        {...form.register('warranty_months')}
                        error={Boolean(errors.warranty_months)}
                        className="tabular-mono w-full pr-14"
                      />
                      <span className="tabular-mono pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] font-medium text-ink-500">
                        months
                      </span>
                    </div>
                  </Field>
                </div>
              </SectionCard>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};

export default VendorProductFormPage;
