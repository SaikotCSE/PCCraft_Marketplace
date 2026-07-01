// VendorProductFormPage — unified create + edit form. Spec §2.7 / §2.4.
//
// Visually modelled on the TechLand / Newegg detail-page references:
//   • Sticky header with breadcrumb + primary CTA anchored top-right.
//   • Hero card: large product name with autoslug preview, brand+category
//     chips, status pill, and a save-draft toggle so vendors don't lose
//     work between sessions.
//   • Two-column layout on lg+: main column carries Basics → Specs →
//     Description → Media, right rail surfaces the Live Preview card
//     and the Inventory & Pricing panel.
//   • Specs renderer is category-aware:
//       - When a category's spec_template uses {group, key, label, type}
//         (laptops, etc.), fields are grouped and rendered as nicely
//         labelled sub-sections matching the reference screenshots
//         (Processor / Memory / Storage / Display / …).
//       - When the template is a flat {key, label, type} list (CPU, RAM,
//         SSD, …) it's rendered as a single tidy grid.
//   • Live preview card on the right rail mirrors what buyers will see in
//     the storefront: hero image, name, price (with strike-through when
//     discounted), a compact spec list, the active status pill.
//   • Footer status bar tracks completion % so vendors see when the form
//     is ready to publish.
//
// All API calls go through axiosInstance; auth state lives in Zustand's
// useAuthStore. Validation runs through Zod (client-side fast-fail;
// server is authoritative).
import { useEffect, useMemo, useState } from 'react';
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
  CheckCircle2,
  Sparkles,
  Lock,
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

// ── Zod schema (client-side fast-fail; server is the source of truth) ─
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

// ── Helpers ───────────────────────────────────────────────────────────
const formatLabel = (key) =>
  key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const slugify = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// One renderer for individual spec inputs. Mirrors the type → widget
// mapping used by the compatibility and recommendations modules.
const SpecField = ({ spec, keyName, value, onChange }) => {
  const baseCls =
    'w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm text-text-primary placeholder:text-text-secondary/60 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20 transition';

  if (spec?.type === 'boolean') {
    return (
      <label className="flex items-center gap-2 rounded-lg border border-surface-200 bg-bg-app px-3 py-2.5 text-sm hover:border-accent-300 transition">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 rounded border-border text-accent-500 focus:ring-accent-500"
        />
        <span className="text-text-primary">
          {spec.label || formatLabel(keyName)}
        </span>
      </label>
    );
  }

  if (spec?.choices?.length) {
    return (
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={baseCls}
      >
        <option value="">— Select —</option>
        {spec.choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  }

  if (spec?.type === 'integer' || spec?.type === 'number' || spec?.type === 'float') {
    return (
      <input
        type="number"
        step={spec.type === 'integer' ? '1' : 'any'}
        value={value ?? ''}
        onChange={(e) =>
          onChange(e.target.value === '' ? null : Number(e.target.value))
        }
        className={baseCls}
        placeholder={spec.unit ? `in ${spec.unit}` : ''}
      />
    );
  }

  // Default — string. Long text if the spec declares a long editor.
  if (spec?.type === 'text') {
    return (
      <textarea
        rows={3}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={baseCls}
      />
    );
  }

  return (
    <input
      type="text"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      className={baseCls}
    />
  );
};

// ── Spec section group (used when spec_template entries carry a `group`) ─
const SpecGroup = ({ title, description, fields, specs, onChange }) => {
  if (!fields.length) return null;
  return (
    <div className="rounded-xl border border-surface-200 bg-white">
      <div className="flex items-start gap-3 border-b border-surface-200 px-5 py-3">
        <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/15">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h4 className="font-heading text-sm font-semibold text-text-primary">
            {title}
          </h4>
          {description && (
            <p className="mt-0.5 text-xs text-text-secondary">{description}</p>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-5 gap-y-4 px-5 py-4 sm:grid-cols-2">
        {fields.map(({ key, ...spec }) => (
          <Field
            key={key}
            label={spec.label || formatLabel(key)}
            hint={spec.hint}
            className="text-text-primary"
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

// ── Section wrapper (collapsible card with icon header) ──────────────
const Section = ({
  title,
  icon: Icon,
  description,
  badge,
  children,
  defaultOpen = true,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-surface-50"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/15">
            <Icon className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-text-primary">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-xs font-normal normal-case text-text-secondary">
                {description}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {badge}
          <ChevronRight
            className={`h-4 w-4 text-text-secondary transition ${open ? 'rotate-90' : ''}`}
          />
        </div>
      </button>
      {open && <div className="border-t border-surface-200 px-5 py-5">{children}</div>}
    </section>
  );
};

// ── Generic field wrapper ─────────────────────────────────────────────
const Field = ({ label, error, hint, children, className = '' }) => (
  <label className={`block ${className}`}>
    {label && (
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
        {label}
      </span>
    )}
    {children}
    {hint && !error && (
      <span className="mt-1 block text-xs text-text-secondary">{hint}</span>
    )}
    {error && (
      <span className="mt-1 block text-xs font-medium text-danger">
        {error}
      </span>
    )}
  </label>
);

// ── Live preview tile ─────────────────────────────────────────────────
const STATUS_BADGE = {
  [PRODUCT_STATUS.ACTIVE]: { tone: 'success', label: 'Active' },
  [PRODUCT_STATUS.DRAFT]: { tone: 'neutral', label: 'Draft' },
  [PRODUCT_STATUS.PAUSED]: { tone: 'warning', label: 'Paused' },
  [PRODUCT_STATUS.HIDDEN]: { tone: 'danger', label: 'Hidden' },
};

const StatusBadge = ({ ok }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
      ok ? 'bg-success/10 text-success' : 'bg-surface-200 text-text-secondary'
    }`}
  >
    <CheckCircle2 className="h-3 w-3" />
    {ok ? 'Ready' : 'Incomplete'}
  </span>
);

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
    (primary?.preview ||
      (primary?.file ? URL.createObjectURL(primary.file) : null));
  const displayName = name?.trim() || 'Your product name';
  const brandName = brand?.name || '';
  const categoryName = category?.name || '';
  const statusBadge = STATUS_BADGE[status] || STATUS_BADGE[PRODUCT_STATUS.DRAFT];
  const specEntries = Object.entries(specs || {}).filter(
    ([, v]) => v !== null && v !== undefined && v !== '',
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
      <div className="border-b border-surface-200 bg-gradient-to-br from-accent-500/10 via-accent-500/5 to-transparent px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-500/15 text-accent-700 ring-1 ring-accent-500/15">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <h3 className="font-heading text-sm font-semibold text-text-primary">
            Storefront preview
          </h3>
        </div>
        <p className="mt-1 text-xs text-text-secondary">
          Mirrors how this product will appear to buyers.
        </p>
      </div>

      <div className="space-y-4 p-4">
        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-surface-100">
          {cover ? (
            <img
              src={cover}
              alt={displayName}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-text-secondary">
              <ImageIcon className="h-8 w-8" />
              <span className="text-xs">Image preview</span>
            </div>
          )}
          <span
            className={`absolute right-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider shadow-sm ${
              statusBadge.tone === 'success'
                ? 'bg-success/15 text-success'
                : statusBadge.tone === 'warning'
                  ? 'bg-warning/15 text-warning'
                  : statusBadge.tone === 'danger'
                    ? 'bg-danger/15 text-danger'
                    : 'bg-surface-200/80 text-text-secondary'
            }`}
          >
            {statusBadge.label}
          </span>
        </div>

        <div>
          {(brandName || categoryName) && (
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
              {[brandName, categoryName].filter(Boolean).join(' · ')}
            </p>
          )}
          <h4 className="mt-1 line-clamp-2 font-heading text-sm font-semibold text-text-primary">
            {displayName}
          </h4>
          {price > 0 && (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-heading text-lg font-bold text-text-primary">
                ৳{(discounted ?? price).toLocaleString()}
              </span>
              {discounted != null && discounted < price && (
                <span className="text-xs text-text-secondary line-through">
                  ৳{price.toLocaleString()}
                </span>
              )}
            </div>
          )}
        </div>

        {specEntries.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-surface-200">
            <table className="w-full text-xs">
              <tbody>
                {specEntries.slice(0, 6).map(([k, v]) => (
                  <tr key={k} className="border-t border-surface-200 first:border-t-0">
                    <td className="bg-surface-50 px-3 py-1.5 align-top font-medium text-text-secondary">
                      {formatLabel(k)}
                    </td>
                    <td className="px-3 py-1.5 text-text-primary">
                      {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {specEntries.length > 6 && (
              <div className="border-t border-surface-200 bg-surface-50 px-3 py-1.5 text-[11px] text-text-secondary">
                +{specEntries.length - 6} more
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ── Completion meter ─────────────────────────────────────────────────
const COMPLETION_FIELDS = [
  'name',
  'brand',
  'category',
  'base_price',
  'short_description',
];
const CompletionMeter = ({ values, specs }) => {
  const filled = COMPLETION_FIELDS.filter((f) => {
    const v = values[f];
    return v !== '' && v !== null && v !== undefined && v !== 0;
  }).length;
  const filledSpecs = Object.values(specs || {}).filter(
    (v) => v !== '' && v !== null && v !== undefined,
  ).length;
  const basePct = Math.round((filled / COMPLETION_FIELDS.length) * 70);
  const specPct = Math.min(30, Math.round((filledSpecs / 8) * 30));
  const pct = basePct + specPct;
  return (
    <div className="flex items-center gap-3 text-xs">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-200">
        <div
          className="h-full bg-accent-500 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="font-medium text-text-secondary">{pct}% complete</span>
    </div>
  );
};

// ── Main page ─────────────────────────────────────────────────────────
const VendorProductFormPage = () => {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(slug);
  usePageTitle(isEdit ? 'Edit product · PCCraft' : 'New product · PCCraft');
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [images, setImages] = useState([]);

  // ?category=<slug> deep-link from the per-shelf "Add product" CTA on
  // VendorStorePage. Only honoured on the create flow (not edit) so we
  // never clobber the category of an existing product via a stale link.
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

  // Hydrate form when editing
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
  const selectedCategorySlug = watched.category;
  const selectedCategory = useMemo(
    () => categories.find((c) => c.slug === selectedCategorySlug) || null,
    [categories, selectedCategorySlug],
  );
  const selectedBrand = useMemo(
    () => brandList.find((b) => b.slug === watched.brand) || null,
    [brandList, watched.brand],
  );
  // spec_template may be an object ({"key": {key,label,type,…}}) or
  // a list. We normalise to an array of field entries.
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

  // Group specs by `group` when present (laptops, monitors, etc.). Flat
  // templates (cpu, ram, ssd) stay in one "Specifications" group.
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

  // Create / update mutation (writes only — images are uploaded separately).
  const saveMutation = useMutation({
    mutationFn: async (values) => {
      const payload = {
        ...values,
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
      // Upload any newly added files.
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
      const msg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.detail ||
        'Save failed.';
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

  const errorCount = Object.keys(form.formState.errors).length;

  return (
    <div className="min-h-full bg-surface-100/60">
      {/* ── Sticky header ─────────────────────────────────────────── */}
      <div className="sticky top-0 z-20 border-b border-surface-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <nav className="flex min-w-0 items-center gap-1.5 text-xs text-text-secondary">
            <Link to={paths.vendorStore()} className="hover:text-text-primary">
              My store
            </Link>
            <ChevronRight className="h-3 w-3" />
            <Link to={paths.vendorProducts()} className="hover:text-text-primary">
              Products
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="truncate font-medium text-text-primary">
              {isEdit ? `Edit · ${existing?.name || slug}` : 'New product'}
            </span>
          </nav>
          <div className="flex items-center gap-2">
            <CompletionMeter values={watched} specs={watched.specs} />
            <button
              type="button"
              onClick={() => navigate(paths.vendorStore())}
              className="rounded-lg border border-surface-200 bg-white px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSaveDraft}
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-200 bg-white px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-50 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save draft
            </button>
            <button
              type="submit"
              form="vendor-product-form"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent-500 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-accent-600 disabled:opacity-50"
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
      </div>

      <form
        id="vendor-product-form"
        onSubmit={form.handleSubmit(onSubmit)}
        className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8"
      >
        {/* ── Hero card ───────────────────────────────────────────── */}
        <section className="overflow-hidden rounded-2xl border border-surface-200 bg-gradient-to-br from-accent-500/8 via-white to-white shadow-sm">
          <div className="grid gap-5 px-6 py-6 sm:grid-cols-3 sm:px-8">
            <div className="sm:col-span-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-accent-600">
                <Sparkles className="h-3 w-3" />
                {isEdit ? 'Editing product' : 'Creating a new product'}
              </div>
              <input
                {...form.register('name')}
                placeholder="Give your product a name"
                className="mt-3 w-full bg-transparent font-heading text-2xl font-semibold text-text-primary placeholder:text-text-secondary/50 focus:outline-none sm:text-3xl"
              />
              {watched.name && (
                <p className="mt-1 text-xs text-text-secondary">
                  URL slug:{' '}
                  <code className="rounded bg-surface-100 px-1.5 py-0.5 text-[11px]">
                    /products/{slugify(watched.name)}
                  </code>
                </p>
              )}
              <p className="mt-3 text-sm text-text-secondary">
                Fill out the basics, attach images, set pricing, and pick the
                category's spec fields.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {selectedBrand && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-accent-500/20 bg-accent-500/10 px-2.5 py-1 text-[11px] font-semibold text-accent-700">
                    <Tag className="h-3 w-3" />
                    {selectedBrand.name}
                  </span>
                )}
                {selectedCategory && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-surface-200 bg-white px-2.5 py-1 text-[11px] font-medium text-text-secondary">
                    <Boxes className="h-3 w-3" />
                    {selectedCategory.name}
                  </span>
                )}
                {watched.base_price > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-surface-200 bg-white px-2.5 py-1 text-[11px] font-medium text-text-secondary">
                    ৳{Number(watched.base_price).toLocaleString()}
                  </span>
                )}
              </div>
              {errorCount > 0 && (
                <p className="mt-3 text-xs font-medium text-danger">
                  {errorCount} field{errorCount === 1 ? '' : 's'} need
                  {errorCount === 1 ? 's' : ''} attention below.
                </p>
              )}
            </div>
            <div className="rounded-xl border border-surface-200 bg-surface-50/80 p-4">
              <h3 className="font-heading text-xs font-semibold uppercase tracking-wider text-text-secondary">
                Listing status
              </h3>
              <select
                {...form.register('status')}
                className="mt-2 w-full rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm font-medium text-text-primary focus:border-accent-500 focus:outline-none"
              >
                <option value={PRODUCT_STATUS.DRAFT}>Draft</option>
                <option value={PRODUCT_STATUS.ACTIVE}>
                  Active — visible to buyers
                </option>
                <option value={PRODUCT_STATUS.PAUSED}>
                  Paused — out of stock vibe
                </option>
                <option value={PRODUCT_STATUS.HIDDEN}>
                  Hidden — admin-only
                </option>
              </select>
              <label className="mt-4 flex items-start gap-2 rounded-lg border border-surface-200 bg-white px-3 py-2.5 text-xs">
                <input
                  type="checkbox"
                  {...form.register('is_featured')}
                  className="mt-0.5 h-4 w-4 rounded border-border text-accent-500 focus:ring-accent-500"
                />
                <span>
                  <span className="block font-semibold text-text-primary">
                    Feature this on the storefront
                  </span>
                  <span className="text-text-secondary">
                    Surfaces your product on the home and category pages.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </section>

        {/* ── Two-column body ─────────────────────────────────────── */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Main column ──────────────────────────────────────── */}
          <div className="space-y-6 lg:col-span-2">
            {/* Basics */}
            <Section
              title="Basics"
              icon={Tag}
              description="Name, brand, category and short copy."
              badge={
                <StatusBadge
                  ok={Boolean(
                    watched.name && watched.brand && watched.category,
                  )}
                />
              }
            >
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <Field
                  label="SKU (auto if blank)"
                  error={form.formState.errors.sku?.message}
                >
                  <input
                    {...form.register('sku')}
                    placeholder="Auto-generated from name"
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                  />
                </Field>
                <Field
                  label="Brand"
                  error={form.formState.errors.brand?.message}
                >
                  <select
                    {...form.register('brand')}
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                  >
                    <option value="">Select a brand</option>
                    {brandList.map((b) => (
                      <option key={b.slug} value={b.slug}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Category"
                  error={form.formState.errors.category?.message}
                  hint={
                    specTemplate.length
                      ? `${specTemplate.length} spec fields will appear below`
                      : null
                  }
                >
                  {/* Category is locked once a value is set — products own a
                      set of structured ``specs`` keyed by the category's
                      ``spec_template``. Changing category mid-edit would
                      orphan saved specs, so the field disables itself the
                      moment a choice is made (via the deep-link
                      ``?category=`` preset, an in-form selection, or the
                      initial hydration on an existing product). */}
                  <select
                    {...form.register('category')}
                    disabled={Boolean(watched.category)}
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20 disabled:cursor-not-allowed disabled:bg-surface-100 disabled:text-text-secondary"
                  >
                    {!watched.category && (
                      <option value="">Select a category</option>
                    )}
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.parent ? `↳ ${c.name}` : c.name}
                      </option>
                    ))}
                  </select>
                  {watched.category && (
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-text-secondary">
                      <Lock className="h-3 w-3" />
                      Category is locked once chosen to keep your spec
                      fields consistent.
                    </p>
                  )}
                </Field>
              </div>
              <Field
                label="Short description (≤ 500 chars)"
                className="mt-5"
                hint="Used in product cards, search results and the storefront."
                error={form.formState.errors.short_description?.message}
              >
                <input
                  {...form.register('short_description')}
                  maxLength={500}
                  placeholder="One-line hook that explains what this product does."
                  className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                />
              </Field>
              <Field
                label="Long description"
                className="mt-5"
                error={form.formState.errors.description?.message}
              >
                <textarea
                  {...form.register('description')}
                  rows={5}
                  placeholder="Marketing copy, key features, what's in the box…"
                  className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                />
              </Field>
            </Section>

            {/* Specs */}
            <Section
              title="Specifications"
              icon={ListChecks}
              description={
                specTemplate.length
                  ? specGroups.length > 1
                    ? `${specGroups.length} grouped sections driven by the selected category.`
                    : `${specTemplate.length} fields driven by the selected category.`
                  : 'Pick a category to reveal its spec fields.'
              }
              badge={
                specTemplate.length ? (
                  <span className="rounded-full bg-accent-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent-700">
                    {specTemplate.length} fields
                  </span>
                ) : null
              }
            >
              {specTemplate.length === 0 ? (
                <div className="flex items-start gap-3 rounded-xl border border-dashed border-surface-300 bg-surface-50/80 px-4 py-5 text-sm text-text-secondary">
                  <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-600" />
                  <p>
                    Specs are driven by each category's template. Choose
                    <span className="mx-1 rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-text-primary">
                      Laptop
                    </span>
                    or
                    <span className="ml-1 mr-1 rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-text-primary">
                      Monitor
                    </span>
                    above to see grouped specs like the reference detail pages.
                  </p>
                </div>
              ) : (
                <Controller
                  name="specs"
                  control={form.control}
                  render={({ field }) => {
                    const specs = field.value || {};
                    const update = (key, val) =>
                      field.onChange({ ...specs, [key]: val });
                    // When the template has only one section (e.g. motherboard,
                    // CPU, RAM, SSD — flat templates) skip the nested
                    // ``SpecGroup`` header card so we don't render the same
                    // "Specifications" title twice (outer ``<Section>`` plus
                    // inner ``<SpecGroup>``). The outer card already provides
                    // the section chrome.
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
                            className="text-text-primary"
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
            </Section>

            {/* Media */}
            <Section
              title="Media"
              icon={ImageIcon}
              description="Up to 8 images. Drag to reorder; the first becomes the storefront hero."
              badge={
                images.length ? (
                  <span className="rounded-full bg-surface-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
                    {images.length} image{images.length === 1 ? '' : 's'}
                  </span>
                ) : null
              }
            >
              <FileUpload value={images} onChange={setImages} />
            </Section>

            {/* Footer status bar */}
            <div className="rounded-2xl border border-surface-200 bg-white px-5 py-4 text-xs text-text-secondary shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  <span>
                    {errorCount === 0
                      ? 'All required fields are filled in.'
                      : `${errorCount} field${errorCount === 1 ? '' : 's'} still need your attention.`}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span>
                    Auto-save: {saveMutation.isPending ? 'saving…' : 'on save'}
                  </span>
                  <span>·</span>
                  <span>
                    {images.filter((i) => i.file).length} new image
                    {images.filter((i) => i.file).length === 1 ? '' : 's'} to
                    upload
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right rail ────────────────────────────────────────── */}
          <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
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

            {/* Pricing */}
            <section className="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
              <div className="flex items-center gap-3 border-b border-surface-200 px-5 py-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/15">
                  <DollarSign className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-text-primary">
                    Pricing
                  </h2>
                  <p className="text-xs text-text-secondary">
                    Set base price, optional discount, and weight.
                  </p>
                </div>
              </div>
              <div className="space-y-4 px-5 py-4">
                <Field
                  label="Base price (BDT)"
                  error={form.formState.errors.base_price?.message}
                >
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-text-secondary">
                      ৳
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      {...form.register('base_price')}
                      className="w-full rounded-lg border border-surface-200 bg-bg-app py-2 pl-7 pr-3 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                    />
                  </div>
                </Field>
                <Field
                  label="Weight (kg)"
                  error={form.formState.errors.weight_kg?.message}
                  hint="Used for shipping calculation."
                >
                  <input
                    type="number"
                    step="0.01"
                    {...form.register('weight_kg')}
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                  />
                </Field>
                <Controller
                  name="discounted_price"
                  control={form.control}
                  render={({ field }) => (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={field.value != null && field.value !== ''}
                        onChange={(e) =>
                          field.onChange(
                            e.target.checked ? field.value ?? 0 : null,
                          )
                        }
                        className="h-4 w-4 rounded border-border text-accent-500 focus:ring-accent-500"
                      />
                      Add discount
                    </label>
                  )}
                />
                {hasDiscount && (
                  <div className="space-y-4 rounded-xl border border-surface-200 bg-surface-50/60 p-3">
                    <Field
                      label="Discounted price"
                      error={form.formState.errors.discounted_price?.message}
                    >
                      <div className="relative">
                        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-text-secondary">
                          ৳
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          {...form.register('discounted_price')}
                          className="w-full rounded-lg border border-surface-200 bg-white py-2 pl-7 pr-3 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                        />
                      </div>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label="Discount start"
                        error={form.formState.errors.discount_start?.message}
                      >
                        <input
                          type="date"
                          {...form.register('discount_start')}
                          className="w-full rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                        />
                      </Field>
                      <Field
                        label="Discount end"
                        error={form.formState.errors.discount_end?.message}
                      >
                        <input
                          type="date"
                          {...form.register('discount_end')}
                          className="w-full rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Inventory */}
            <section className="overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
              <div className="flex items-center gap-3 border-b border-surface-200 px-5 py-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/15">
                  <Package className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-text-primary">
                    Inventory
                  </h2>
                  <p className="text-xs text-text-secondary">
                    Stock, low-stock alert, warranty.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 px-5 py-4">
                <Field
                  label="Stock quantity"
                  error={form.formState.errors.stock_quantity?.message}
                >
                  <input
                    type="number"
                    {...form.register('stock_quantity')}
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                  />
                </Field>
                <Field
                  label="Low-stock alert"
                  error={form.formState.errors.low_stock_threshold?.message}
                >
                  <input
                    type="number"
                    {...form.register('low_stock_threshold')}
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                  />
                </Field>
                <Field
                  label="Warranty (months)"
                  error={form.formState.errors.warranty_months?.message}
                  className="col-span-2"
                >
                  <input
                    type="number"
                    {...form.register('warranty_months')}
                    className="w-full rounded-lg border border-surface-200 bg-bg-app px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20"
                  />
                </Field>
              </div>
            </section>
          </div>
        </div>
      </form>
    </div>
  );
};

export default VendorProductFormPage;
