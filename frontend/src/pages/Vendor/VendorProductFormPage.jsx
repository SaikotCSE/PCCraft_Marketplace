// VendorProductFormPage — list a new product (/vendor/products/new, optionally
// with ?category=<slug>) or edit one (/vendor/products/:slug/edit).
//
// The page has its own look: graphite and cyan, amber for "needs attention",
// monospace for spec values. Each section shows whether it is empty, begun,
// ready or wrong, and the preview updates as the vendor types.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from '@utils/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Loader2,
  Save,
  Send,
  ChevronRight,
  Tag,
  Boxes,
  Info,
  Check,
  Sparkles,
  Cpu,
  MemoryStick,
  HardDrive,
  MonitorSmartphone,
  CircuitBoard,
  ChevronDown,
  AlertTriangle,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import FileUpload from '@/components/common/FileUpload';
import Skeleton from '@/components/common/Skeleton';
import { vendorService } from '@/services/vendorService';
import { mapServerErrorsToForm } from '@/services/axiosInstance';
import { brandService } from '@/services/brandService';
import { categoryService } from '@/services/categoryService';
import { MAX_PRODUCT_IMAGES, PRODUCT_STATUS } from '@/utils/constants';
import { specToText, textToSpec } from '@/utils/specValues';
import { paths } from '@/routes/routePaths';

// ── What the form accepts (the API checks again) ────────────────
const count = z.coerce.number().int('Use a whole number').min(0, 'Cannot be negative');
const productSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required').max(255),
    brand: z.string().min(1, 'Brand is required'),
    category: z.string().min(1, 'Category is required'),
    short_description: z.string().trim().max(500),
    description: z.string().trim(),
    base_price: z.coerce.number().positive('Enter a price above 0'),
    // null: no discount
    discounted_price: z.coerce.number().positive('Enter a price above 0').nullable(),
    discount_start: z.string(),
    discount_end: z.string(),
    sku: z.string().trim().max(80),
    stock_quantity: count,
    low_stock_threshold: count,
    weight_kg: z.union([
      z.literal('').transform(() => null),
      z.coerce.number().min(0, 'Cannot be negative'),
    ]),
    warranty_months: count,
    status: z.string(),
    specs: z.record(z.string(), z.string()),
  })
  .superRefine((d, ctx) => {
    if (d.discounted_price === null) return;
    const issue = (path, message) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (d.discounted_price >= d.base_price) {
      issue('discounted_price', 'Must be less than the base price');
    }
    if (d.discount_start && d.discount_end && d.discount_end < d.discount_start) {
      issue('discount_end', 'Must not be before the start');
    }
  });

const EMPTY = {
  name: '',
  brand: '',
  category: '',
  short_description: '',
  description: '',
  base_price: '',
  discounted_price: null,
  discount_start: '',
  discount_end: '',
  sku: '',
  stock_quantity: 0,
  low_stock_threshold: 5,
  weight_kg: '',
  warranty_months: 0,
  status: PRODUCT_STATUS.DRAFT,
  specs: {},
};

const toForm = (product) => ({
  ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, product[key] ?? EMPTY[key]])),
  brand: product.brand?.slug ?? '',
  category: product.category?.slug ?? '',
  discount_start: product.discount_start?.slice(0, 10) ?? '',
  discount_end: product.discount_end?.slice(0, 10) ?? '',
  specs: Object.fromEntries(
    Object.entries(product.specs ?? {}).map(([key, value]) => [key, specToText(value)]),
  ),
});

/** The request body. `template` is the category's list of spec fields. */
const toPayload = (values, template) => {
  const discounted = values.discounted_price !== null;
  const { start, end } = {
    start: discounted && values.discount_start ? `${values.discount_start}T00:00:00` : null,
    end: discounted && values.discount_end ? `${values.discount_end}T23:59:59` : null,
  };
  const payload = {
    ...values,
    // Required by the API and unique within the shop.
    sku: values.sku || slugify(values.name).slice(0, 60) || `sku-${Date.now().toString(36)}`,
    discount_start: start,
    discount_end: end,
    specs: Object.fromEntries(
      template
        .map(({ key, type }) => [key, textToSpec(type, values.specs[key])])
        .filter(([, value]) => value !== undefined),
    ),
  };
  if (template.length === 0) delete payload.specs; // nothing was shown to edit
  if (values.status === PRODUCT_STATUS.HIDDEN) delete payload.status; // an admin's decision
  return payload;
};

/** Brings the stored photos in line with the ones in the form. */
const saveImages = async (slug, stored, images) => {
  const kept = new Set(images.map((image) => image.id));
  for (const { id } of stored) {
    if (!kept.has(id)) await vendorService.deleteImage(slug, id);
  }
  const files = images.filter((image) => image.file);
  let added = [];
  if (files.length > 0) {
    const body = new FormData();
    files.forEach((image) => body.append('images', image.file));
    added = await vendorService.addImages(slug, body);
  }
  if (images.length === 0) return;
  const ids = images.map((image) => image.id ?? added[files.indexOf(image)].id);
  await vendorService.reorderImages(slug, ids);
  await vendorService.setPrimaryImage(
    slug,
    ids[Math.max(0, images.findIndex((image) => image.is_primary))],
  );
};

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

// A number field also accepts "-", "+" and "e", which make no sense here.
const blockNegative = (e) => {
  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
};

// ── Input primitives (default / hover / focus / error / disabled) ──
const inputBase =
  'block w-full min-w-0 max-w-full box-border rounded-md border bg-white py-2 text-sm text-ink-900 ' +
  'placeholder:text-ink-400 transition-colors duration-150 outline-none ' +
  'disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-ink-400 ' +
  '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
const inputDefault =
  'border-slate-400 hover:border-cyan-500 focus:border-cyan-500 focus:shadow-[0_0_0_3px_rgba(6,182,212,0.20)]';
const inputError =
  'border-danger-500 bg-danger-100/40 focus:border-danger-500 focus:shadow-[0_0_0_3px_rgba(239,68,68,0.18)]';

// `padding` makes room for a unit inside the box.
const TextInput = ({ error, className, padding = 'px-3', ...props }) => (
  <input
    className={cx(inputBase, padding, error ? inputError : inputDefault, className)}
    {...props}
  />
);
const TextArea = ({ error, rows = 4, ...props }) => (
  <textarea
    rows={rows}
    className={cx(
      inputBase,
      'resize-y px-3 leading-relaxed',
      error ? inputError : inputDefault,
    )}
    {...props}
  />
);
const SelectInput = ({ error, children, ...props }) => (
  <span className="relative block">
    <select
      className={cx(inputBase, 'appearance-none pl-3 pr-9', error ? inputError : inputDefault)}
      {...props}
    >
      {children}
    </select>
    <ChevronDown
      aria-hidden="true"
      className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
    />
  </span>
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
  <label className={`block w-full min-w-0 ${className}`}>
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
  </label>
);

// The input for one spec, by its type in the category's template. The form keeps
// every spec as text (see utils/specValues).
const SpecField = ({ type, error, value = '', onChange }) => {
  if (type === 'bool') {
    return (
      <SelectInput error={error} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not specified</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </SelectInput>
    );
  }
  const number = type === 'int' || type === 'float';
  return (
    <TextInput
      {...(number && {
        type: 'number',
        min: 0,
        step: type === 'int' ? 1 : 'any',
        onKeyDown: blockNegative,
      })}
      error={error}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="tabular-mono"
    />
  );
};

const SPEC_HINTS = {
  'list[str]': 'Separate several with commas',
  dict: 'For example 2.5in: 2, 3.5in: 4',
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
  [PRODUCT_STATUS.HIDDEN]: { dot: 'bg-danger-500', label: 'Hidden', help: 'Hidden by an admin' },
};

const LivePreview = ({
  slug,
  name,
  brand,
  category,
  price,
  discounted,
  images,
  stock,
  status,
  specs,
}) => {
  const primary = images.find((i) => i.is_primary) || images[0];
  const cover = primary?.url || primary?.preview;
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
    discounted > 0 && discounted < price;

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
          /products/{slug || slugify(name)}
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
        <h2 className="line-clamp-2 font-heading text-base font-semibold leading-snug tracking-tight text-ink-900">
          {displayName}
        </h2>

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
            {hasDiscount && (
              <span className="rounded-sm bg-success-100 px-1.5 py-0.5 text-[10px] font-semibold text-success-700">
                −{Math.round(((price - discounted) / price) * 100)}%
              </span>
            )}
            <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-ink-500">
              {stock > 0 ? 'In stock' : 'Out of stock'}
            </span>
          </div>
        ) : (
          <div className="flex items-baseline gap-2">
            <span className="tabular-mono font-heading text-2xl font-semibold text-ink-400">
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
                  {v === 'true' ? 'Yes' : v === 'false' ? 'No' : v}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-[11px] text-ink-500">
            The specs you fill in appear here.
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
                done && 'border-cyan-700 bg-cyan-700 text-white',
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
  const sections = useRef({}); // step key → element

  // Reference data
  const { data: brandList, isError: noBrands } = useQuery({
    queryKey: ['brands-list'],
    queryFn: () => brandService.list(),
  });
  const { data: categoryTree, isError: noCategories } = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });
  const categories = useMemo(() => {
    const flat = [];
    const walk = (node, depth) => {
      flat.push({ ...node, depth });
      node.children?.forEach((child) => walk(child, depth + 1));
    };
    categoryTree?.forEach((root) => walk(root, 0));
    return flat;
  }, [categoryTree]);

  // Existing product (edit only)
  const {
    data: existing,
    error: loadError,
    refetch,
  } = useQuery({
    queryKey: ['vendor-product', slug],
    queryFn: () => vendorService.myProduct(slug),
    enabled: isEdit,
    staleTime: 0,
  });

  const form = useForm({
    resolver: zodResolver(productSchema),
    defaultValues: { ...EMPTY, category: searchParams.get('category') ?? '' },
  });

  // Hydrate form when editing.
  useEffect(() => {
    if (!existing) return;
    form.reset(toForm(existing));
    setImages(
      existing.images.map((img) => ({
        id: img.id,
        url: img.image,
        alt_text: img.alt_text,
        is_primary: img.is_primary,
      })),
    );
  }, [existing, form]);

  const watched = form.watch();
  const errors = form.formState.errors;
  const selectedCategory = categories.find((c) => c.slug === watched.category);
  const selectedBrand = brandList?.find((b) => b.slug === watched.brand);

  const specTemplate = selectedCategory?.spec_template ?? [];
  const filledSpecs = specTemplate.filter(({ key }) => watched.specs[key]?.trim()).length;
  const hasDiscount = watched.discounted_price !== null;
  const hidden = watched.status === PRODUCT_STATUS.HIDDEN;

  const wrong = (...fields) => fields.some((field) => errors[field]);
  const sectionState = {
    basics: wrong('name', 'brand', 'category', 'sku', 'short_description')
      ? 'error'
      : watched.name && watched.brand && watched.category
        ? 'complete'
        : watched.name || watched.brand || watched.category
          ? 'progress'
          : 'empty',
    specs: wrong('specs')
      ? 'error'
      : filledSpecs === 0
        ? 'empty'
        : filledSpecs >= specTemplate.length / 2
          ? 'complete'
          : 'progress',
    media: images.length > 0 ? 'complete' : 'empty',
    pricing: wrong('base_price', 'discounted_price', 'discount_end', 'weight_kg')
      ? 'error'
      : Number(watched.base_price) > 0
        ? 'complete'
        : 'empty',
    inventory: wrong('stock_quantity', 'low_stock_threshold', 'warranty_months')
      ? 'error'
      : Number(watched.stock_quantity) > 0
        ? 'complete'
        : 'empty',
  };
  const completedKeys = STEPS.map((step) => step.key).filter(
    (key) => sectionState[key] === 'complete',
  );

  // Wait for the lists: a <select> can't show a value it has no option for yet.
  const ready = Boolean(brandList && categoryTree && (!isEdit || existing));

  // Track active section in viewport, once the sections are there.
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
    Object.values(sections.current).forEach((el) => el && obs.observe(el));
    return () => obs.disconnect();
  }, [ready]);

  const jumpTo = (key) => {
    const el = sections.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveStep(key);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async (values) => {
      const payload = toPayload(values, specTemplate);
      const product = isEdit
        ? await vendorService.updateProduct(slug, payload)
        : await vendorService.createProduct(payload);
      try {
        await saveImages(product.slug, existing?.images ?? [], images);
        return { product, imagesSaved: true };
      } catch {
        return { product, imagesSaved: false }; // the API client said why
      }
    },
    onSuccess: ({ product, imagesSaved }) => {
      qc.invalidateQueries({ queryKey: ['vendor-product'] });
      qc.invalidateQueries({ queryKey: ['vendor-products'] });
      qc.invalidateQueries({ queryKey: ['product'] });
      if (imagesSaved) {
        toast.success(isEdit ? 'Product updated' : 'Product created');
        navigate(paths.vendorStore());
      } else {
        toast.error('The product is saved, but not all of its photos. Please check them.');
        navigate(paths.vendorProductEdit(product.slug), { replace: true });
      }
    },
    onError: (err) => {
      mapServerErrorsToForm(err, form.setError);
      setCollapsed({});
    },
  });

  /** Checks the form and saves it, with `status` if one is given. */
  const save = (status) =>
    form.handleSubmit(
      (values) => saveMutation.mutate({ ...values, status: status ?? values.status }),
      () => setCollapsed({}), // show what is wrong
    );

  if (loadError?.response?.status === 404) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <EmptyState
          title="Product not found"
          description="It is not in your shop, or it was deleted."
          actionLabel="Back to your products"
          onAction={() => navigate(paths.vendorProducts())}
        />
      </div>
    );
  }
  if (loadError || noBrands || noCategories) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <ErrorState
          title={loadError ? 'Could not load the product' : 'Could not load brands and categories'}
          onRetry={() => (loadError ? refetch() : window.location.reload())}
        />
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  const sectionProps = (key) => ({
    ref: (el) => {
      sections.current[key] = el;
    },
    'data-step': key,
    className: 'scroll-mt-32',
  });
  const toggle = (key) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));
  const isCollapsed = (key) => Boolean(collapsed[key]);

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
            <h1 className="truncate font-semibold text-ink-900">
              {isEdit ? `Edit · ${existing.name}` : 'New product'}
            </h1>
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
              {completedKeys.length}/{STEPS.length} sections
            </span>
            <button
              type="button"
              onClick={() => navigate(paths.vendorStore())}
              className="rounded-md px-3 py-2 text-xs font-medium text-ink-500 transition hover:text-ink-900"
            >
              Cancel
            </button>
            {!isEdit && (
              <button
                type="button"
                onClick={save(PRODUCT_STATUS.DRAFT)}
                disabled={saveMutation.isPending}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-ink-900 transition hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save draft
              </button>
            )}
            <button
              type="submit"
              form="vendor-product-form"
              disabled={saveMutation.isPending}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-cyan-700 px-4 text-xs font-semibold text-white shadow-[var(--shadow-elev-md)] transition hover:bg-cyan-800 hover:shadow-[var(--shadow-elev-lg)] disabled:opacity-50"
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
        noValidate
        onSubmit={save(isEdit ? undefined : PRODUCT_STATUS.ACTIVE)}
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
              </div>
              <input
                {...form.register('name')}
                placeholder="Give your product a name"
                aria-label="Product name"
                className="mt-4 w-full bg-transparent font-display text-3xl font-semibold tracking-tight text-white placeholder:text-slate-500 focus:outline-none sm:text-4xl lg:text-5xl"
              />
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                {errors.name && (
                  <span role="alert" className="font-medium text-rose-300">
                    {errors.name.message}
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
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-300">
                Listing status
              </h2>
              {!isEdit ? (
                <p className="mt-2 text-xs text-slate-300">
                  “Publish product” puts it on sale right away. “Save draft” keeps it to yourself
                  until you publish it.
                </p>
              ) : hidden ? (
                <p className="mt-2 text-xs text-slate-300">
                  An admin has hidden this product, so shoppers can’t see it. Contact support to
                  have it shown again.
                </p>
              ) : (
                <div className="mt-2">
                  <SelectInput aria-label="Listing status" {...form.register('status')}>
                    <option value={PRODUCT_STATUS.DRAFT}>Draft: only you see it</option>
                    <option value={PRODUCT_STATUS.ACTIVE}>Active: on sale</option>
                    <option value={PRODUCT_STATUS.PAUSED}>Paused: off sale for now</option>
                  </SelectInput>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Two-column body ───────────────────────────────────── */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {/* BASICS */}
            <div {...sectionProps('basics')}>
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
                        ? `${specTemplate.length} spec fields to fill in below`
                        : null
                    }
                  >
                    <SelectInput
                      {...form.register('category')}
                      disabled={isEdit}
                      error={Boolean(errors.category)}
                    >
                      <option value="">Select a category</option>
                      {categories.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {'— '.repeat(c.depth) + c.name}
                        </option>
                      ))}
                    </SelectInput>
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
            <div {...sectionProps('specs')}>
              <SectionCard
                index={2}
                title="Specifications"
                description={
                  specTemplate.length
                    ? 'The PC builder uses these to check whether parts fit together.'
                    : 'They depend on the category.'
                }
                state={sectionState.specs}
                collapsed={isCollapsed('specs')}
                onToggle={() => toggle('specs')}
                countMeta={
                  specTemplate.length ? (
                    <span className="tabular-mono text-[11px] text-ink-500">
                      {filledSpecs} / {specTemplate.length} filled
                    </span>
                  ) : null
                }
              >
                {specTemplate.length === 0 ? (
                  <div className="flex items-start gap-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-sm text-ink-500">
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-cyan-100 text-cyan-700">
                      <Info className="h-5 w-5" />
                    </div>
                    <p>
                      {selectedCategory
                        ? `“${selectedCategory.name}” has no spec fields. Use the description instead.`
                        : 'Choose a category above and its spec fields appear here.'}
                    </p>
                  </div>
                ) : (
                  <Controller
                    name="specs"
                    control={form.control}
                    render={({ field }) => {
                      const specs = field.value;
                      return (
                        <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                          {specTemplate.map(({ key, label, type }) => (
                            <Field
                              key={key}
                              label={label || formatLabel(key)}
                              hint={SPEC_HINTS[type]}
                              error={errors.specs?.[key]?.message}
                            >
                              <SpecField
                                type={type}
                                error={errors.specs?.[key]}
                                value={specs[key]}
                                onChange={(value) => field.onChange({ ...specs, [key]: value })}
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
            <div {...sectionProps('media')}>
              <SectionCard
                index={3}
                title="Media"
                description="Up to 8 photos. Drag to reorder; the starred one becomes the storefront hero."
                state={sectionState.media}
                collapsed={isCollapsed('media')}
                onToggle={() => toggle('media')}
                countMeta={
                  <span className="tabular-mono text-[11px] text-ink-500">
                    {images.length} / {MAX_PRODUCT_IMAGES}
                  </span>
                }
              >
                <FileUpload value={images} onChange={setImages} />
              </SectionCard>
            </div>

          </div>

          {/* ── Right rail ──────────────────────────────────────── */}
          <div className="min-w-0 space-y-6 lg:sticky lg:top-32 lg:self-start">
            <LivePreview
              slug={slug}
              name={watched.name}
              brand={selectedBrand}
              category={selectedCategory}
              price={Number(watched.base_price) || 0}
              discounted={
                watched.discounted_price ? Number(watched.discounted_price) : null
              }
              images={images}
              stock={Number(watched.stock_quantity)}
              status={isEdit ? watched.status : PRODUCT_STATUS.DRAFT}
              specs={Object.fromEntries(
                specTemplate.map(({ key }) => [key, watched.specs[key]]),
              )}
            />

            {/* PRICING */}
            <div {...sectionProps('pricing')}>
              <SectionCard
                index={4}
                title="Pricing"
                description="Price, optional discount, weight."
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
                        className="tabular-mono"
                        padding="pl-7 pr-3"
                      />
                    </div>
                  </Field>
                  <Field
                    label="Weight"
                    hint="Shown on the product page"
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
                        className="tabular-mono"
                        padding="pl-3 pr-12"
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
                        checked={field.value !== null}
                        onChange={(e) =>
                          field.onChange(e.target.checked ? '' : null)
                        }
                        className="h-4 w-4 rounded border-slate-300 text-cyan-500 focus:ring-cyan-500"
                      />
                      Offer a discount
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
                          className="tabular-mono"
                          padding="pl-7 pr-3"
                        />
                      </div>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label="First day"
                        hint="Empty: right away"
                        error={errors.discount_start?.message}
                      >
                        <TextInput
                          type="date"
                          {...form.register('discount_start')}
                          error={Boolean(errors.discount_start)}
                          className="tabular-mono"
                        />
                      </Field>
                      <Field
                        label="Last day"
                        hint="Empty: until you stop it"
                        error={errors.discount_end?.message}
                      >
                        <TextInput
                          type="date"
                          {...form.register('discount_end')}
                          error={Boolean(errors.discount_end)}
                          className="tabular-mono"
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </SectionCard>
            </div>

            {/* INVENTORY */}
            <div {...sectionProps('inventory')}>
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
                    hint="Marked as low from here down"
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
                        className="tabular-mono"
                        padding="pl-3 pr-16"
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
