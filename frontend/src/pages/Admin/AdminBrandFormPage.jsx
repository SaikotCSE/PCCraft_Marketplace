// AdminBrandFormPage — Module 9 admin create/edit form for Brand.
//
// Mounted at /admin/brands/new (create) and /admin/brands/:slug/edit
// (edit). The same payload shape drives the slide-over modal on the
// list page, so changes here stay consistent with quick-edit UX.
//
// Backend auto-slugs from ``name`` when ``slug`` is blank; we let it
// do that and surface a live preview while the user types.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Tags,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import ErrorState from '@components/common/ErrorState';
import Modal from '@components/common/Modal';
import StatusBadge from '@components/common/StatusBadge';
import { adminService } from '@services/adminService';
import { paths } from '@/routes/routePaths';
import { mediaUrl } from '@/utils/mediaUrl';

const EMPTY = {
  name: '',
  slug: '',
  description: '',
  website: '',
  is_featured: false,
  is_active: true,
  logo: null,
  banner: null,
};

// Slug preview — mirrors backend slugify closely enough for instant feedback.
const slugPreview = (raw) =>
  String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);

const AdminBrandFormPage = () => {
  usePageTitle('Brand · Admin · PCCraft');
  const navigate = useNavigate();
  const { slug } = useParams();
  const isEdit = Boolean(slug);
  const queryClient = useQueryClient();

  const [form, setForm] = useState(EMPTY);
  const [logoFile, setLogoFile] = useState(null);
  const [bannerFile, setBannerFile] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const logoInputRef = useRef(null);

  const detail = useQuery({
    queryKey: ['admin', 'brand', slug],
    queryFn: () => adminService.getBrand(slug),
    enabled: isEdit,
  });

  useEffect(() => {
    if (detail.data && isEdit) {
      const d = detail.data;
      setForm({
        name: d.name || '',
        slug: d.slug || '',
        description: d.description || '',
        website: d.website || '',
        is_featured: Boolean(d.is_featured),
        is_active: d.is_active !== false,
        logo: d.logo || null,
        banner: d.banner || null,
      });
    }
  }, [detail.data, isEdit]);

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      isEdit
        ? adminService.updateBrand(slug, payload)
        : adminService.createBrand(payload),
    onSuccess: () => {
      toast.success(isEdit ? 'Brand updated' : 'Brand created');
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      // Mirror into public storefront caches so /brands, the search
      // sidebar, the home strip, and the navbar mega-menu refetch and
      // reflect the change. The 'brand-detail' prefix covers any single-
      // brand storefront pages.
      queryClient.invalidateQueries({ queryKey: ['brands-list'] });
      queryClient.invalidateQueries({ queryKey: ['brand-detail'] });
      navigate(paths.adminBrands());
    },
    onError: (err) => {
      const message =
        err?.response?.data?.error?.message ||
        'Save failed';
      toast.error(message);
    },
  });

  // Soft-delete (archive) and restore — mirrors the buttons on the
  // admin list page so the user can manage a brand's lifecycle from
  // either surface. Both mutations invalidate the same caches the
  // save mutation does, so the public storefront, navbar mega-menu,
  // search sidebar, and home strip all stay in sync.
  const deleteMutation = useMutation({
    mutationFn: () => adminService.deleteBrand(slug),
    onSuccess: () => {
      toast.success('Brand archived');
      setConfirmDelete(false);
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'brand', slug] });
      queryClient.invalidateQueries({ queryKey: ['brands-list'] });
      queryClient.invalidateQueries({ queryKey: ['brand-detail'] });
      navigate(paths.adminBrands());
    },
    onError: (err) => {
      const message =
        err?.response?.data?.error?.message ||
        'Could not archive this brand.';
      toast.error(message);
    },
  });

  const restoreMutation = useMutation({
    mutationFn: () => adminService.restoreBrand(slug),
    onSuccess: () => {
      toast.success('Brand restored');
      queryClient.invalidateQueries({ queryKey: ['admin', 'brands'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'brand', slug] });
      queryClient.invalidateQueries({ queryKey: ['brands-list'] });
      queryClient.invalidateQueries({ queryKey: ['brand-detail'] });
    },
    onError: (err) => {
      const message =
        err?.response?.data?.error?.message ||
        'Could not restore this brand.';
      toast.error(message);
    },
  });

  const set = (key) => (e) => {
    const v =
      e?.target?.type === 'checkbox' ? e.target.checked : e?.target?.value ?? e;
    setForm((p) => ({ ...p, [key]: v }));
  };

  const onPickLogo = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setLogoFile(f);
    setForm((p) => ({ ...p, logo: URL.createObjectURL(f) }));
  };

  const onPickBanner = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setBannerFile(f);
    setForm((p) => ({ ...p, banner: URL.createObjectURL(f) }));
  };

  const onSubmit = (e) => {
    e.preventDefault();
    // Build a FormData payload so file fields reach DRF's MultiPartParser
    // rather than JSONParser (axios sets boundary automatically when the
    // body is FormData — see axiosInstance request interceptor).
    const payload = new FormData();
    payload.append('name', form.name || '');
    if (form.slug) payload.append('slug', form.slug);
    if (form.description) payload.append('description', form.description);
    if (form.website) payload.append('website', form.website);
    payload.append('is_featured', String(Boolean(form.is_featured)));
    payload.append('is_active', String(form.is_active !== false));
    if (logoFile) payload.append('logo', logoFile);
    if (bannerFile) payload.append('banner', bannerFile);
    saveMutation.mutate(payload);
  };

  if (isEdit && detail.isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-text-secondary">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (isEdit && detail.isError) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <ErrorState
          title="Could not load brand"
          description="We couldn't fetch this brand. It may have been removed."
          onRetry={() => detail.refetch()}
        >
          <Link
            to={paths.adminBrands()}
            className="mt-3 inline-block text-sm font-medium text-accent-500 hover:text-accent-600"
          >
            ← Back to brands
          </Link>
        </ErrorState>
      </div>
    );
  }

  // What the slug will look like on save (live preview that respects
  // the user's manual override if they typed one).
  const liveSlug = form.slug || slugPreview(form.name) || 'brand';

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={paths.adminBrands()}
            className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to brands
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-bold text-text-primary">
            {isEdit ? `Edit brand` : 'New brand'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={paths.brands()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-100"
            title="Open the public Brands directory"
          >
            <Globe className="h-3.5 w-3.5" /> Directory
          </Link>
          {isEdit && (
            <Link
              to={`${paths.products()}?brand=${encodeURIComponent(slug || liveSlug)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-100"
              title="Preview this brand's storefront filter"
            >
              <ExternalLink className="h-3.5 w-3.5" /> View products
            </Link>
          )}
          {isEdit && detail.data && (
            <>
              <span className="hidden h-5 w-px bg-border sm:block" />
              {detail.data.is_active === false ? (
                <button
                  type="button"
                  onClick={() => restoreMutation.mutate()}
                  disabled={restoreMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                  title="Bring this brand back to the storefront"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {restoreMutation.isPending ? 'Restoring…' : 'Restore'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                  title="Hide this brand from the storefront (reversible)"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Archive
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <form
        onSubmit={onSubmit}
        className="grid gap-5 lg:grid-cols-[1fr_320px]"
      >
        {/* Left column: editor */}
        <div className="space-y-5">
          <Section title="Identity">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" required>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={set('name')}
                  className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                  maxLength={120}
                />
              </Field>
              <Field label="Slug" hint="Leave blank to auto-generate from name.">
                <input
                  type="text"
                  value={form.slug}
                  onChange={set('slug')}
                  className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                  maxLength={140}
                  placeholder={slugPreview(form.name) || 'auto'}
                />
                <p className="mt-1 truncate text-xs text-text-secondary">
                  Public URL:{' '}
                  <span className="font-mono text-text-primary">
                    /brands/{liveSlug}
                  </span>
                </p>
              </Field>
            </div>

            <Field label="Description">
              <textarea
                rows={4}
                value={form.description}
                onChange={set('description')}
                className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                placeholder="Brief history, product lines, distinguishing traits…"
              />
            </Field>

            <Field label="Website">
              <div className="relative">
                <Globe className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-text-secondary" />
                <input
                  type="url"
                  value={form.website}
                  onChange={set('website')}
                  className="w-full rounded-md border border-border bg-surface py-1.5 pl-8 pr-3 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
                  placeholder="https://example.com"
                />
              </div>
            </Field>
          </Section>

          <Section title="Branding">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Logo" hint="PNG / JPG / WebP, max 2 MB.">
                <div className="flex items-start gap-3">
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-surface-300 bg-surface-50">
                    {form.logo ? (
                      <img
                        src={mediaUrl(form.logo)}
                        alt="Logo preview"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <ImagePlus className="h-7 w-7 text-text-secondary" />
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-surface-50"
                    >
                      <UploadCloud className="h-3.5 w-3.5" /> Upload logo
                    </button>
                    {form.logo && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((p) => ({ ...p, logo: null }));
                          setLogoFile(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        <X className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                    <p className="text-[11px] text-text-secondary">
                      Square logos work best — shown on cards and filters.
                    </p>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={onPickLogo}
                    />
                  </div>
                </div>
              </Field>

              <Field label="Banner" hint="Optional — wide header image, max 8 MB.">
                <div className="flex items-start gap-3">
                  <div className="flex h-24 w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-surface-300 bg-surface-50">
                    {form.banner ? (
                      <img
                        src={mediaUrl(form.banner)}
                        alt="Banner preview"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="h-7 w-7 text-text-secondary" />
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const inp = document.createElement('input');
                        inp.type = 'file';
                        inp.accept = 'image/*';
                        inp.onchange = onPickBanner;
                        inp.click();
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-surface-50"
                    >
                      <UploadCloud className="h-3.5 w-3.5" /> Upload banner
                    </button>
                    {form.banner && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((p) => ({ ...p, banner: null }));
                          setBannerFile(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        <X className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                    <p className="text-[11px] text-text-secondary">
                      Wide format (≥ 1200×300) — shown above the product
                      grid on the brand page.
                    </p>
                  </div>
                </div>
              </Field>
            </div>
          </Section>

          <Section title="Visibility" description="Featured brands appear in the homepage carousel. Active brands are visible to customers.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Featured">
                <Toggle
                  checked={form.is_featured}
                  onChange={set('is_featured')}
                  label={form.is_featured ? 'Featured' : 'Standard'}
                />
              </Field>
              <Field label="Active">
                <Toggle
                  checked={form.is_active}
                  onChange={set('is_active')}
                  label={form.is_active ? 'Active' : 'Inactive'}
                />
              </Field>
            </div>
          </Section>
        </div>

        {/* Right column: live preview + actions */}
        <aside className="space-y-4">
          <div className="sticky top-20 space-y-4">
            <div className="overflow-hidden rounded-2xl border border-surface-200 bg-surface shadow-sm">
              <div className="relative h-20 w-full bg-gradient-to-br from-surface-100 via-surface-50 to-surface-200">
                {form.banner && (
                  <img
                    src={mediaUrl(form.banner)}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
                {form.is_featured && (
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold uppercase text-white shadow">
                    <Star className="h-3 w-3 fill-current" /> Featured
                  </span>
                )}
                {form.is_active === false && (
                  <span className="absolute left-2 top-2">
                    <StatusBadge status="INACTIVE" size="sm" />
                  </span>
                )}
              </div>
              <div className="space-y-2 px-4 pb-4">
                <div className="-mt-8 flex h-16 w-16 items-center justify-center rounded-xl border-4 border-surface bg-surface shadow-sm">
                  {form.logo ? (
                    <img
                      src={mediaUrl(form.logo)}
                      alt="Logo preview"
                      className="h-full w-full rounded-lg object-contain"
                    />
                  ) : (
                    <Tags className="h-7 w-7 text-text-secondary" />
                  )}
                </div>
                <div>
                  <p className="font-heading text-base font-semibold text-text-primary">
                    {form.name || 'Brand name'}
                  </p>
                  <p className="truncate text-xs text-text-secondary">
                    /{liveSlug}
                  </p>
                </div>
                <p className="line-clamp-3 text-xs text-text-secondary">
                  {form.description || 'A short description will appear here.'}
                </p>
                {form.is_active === false ? (
                  <StatusBadge status="INACTIVE" size="sm" />
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold uppercase text-emerald-700">
                    <Sparkles className="h-3.5 w-3.5" /> Live
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-surface-200 bg-surface p-4 shadow-sm">
              <h3 className="font-heading text-sm font-semibold text-text-primary">
                Save changes
              </h3>
              <p className="mt-1 text-xs text-text-secondary">
                Updating{' '}
                <span className="font-medium text-text-primary">
                  {form.name || 'this brand'}
                </span>{' '}
                reorders the storefront list and refreshes the homepage
                carousel if featured.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={saveMutation.isPending || !form.name.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {saveMutation.isPending
                    ? 'Saving…'
                    : isEdit
                    ? 'Save changes'
                    : 'Create brand'}
                </button>
                <Link
                  to={paths.adminBrands()}
                  className="inline-flex items-center justify-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100"
                >
                  Cancel
                </Link>
              </div>
            </div>
          </div>
        </aside>
      </form>

      {/* Confirm archive — same UX as the list page so the admin can
          soft-delete from either surface. The request will be rejected
          if any active product is still linked to this brand. */}
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        size="sm"
        title="Archive brand?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-md bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger/90 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              {deleteMutation.isPending ? 'Archiving…' : 'Archive brand'}
            </button>
          </>
        }
      >
        <div className="flex gap-3 text-sm">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1 text-text-secondary">
            <p>
              <span className="font-medium text-text-primary">
                {detail.data?.name || 'This brand'}
              </span>{' '}
              will be hidden from the storefront. You can bring it back
              later with the Restore button on this page.
            </p>
            {detail.data?.product_count > 0 && (
              <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                This brand is still linked to {detail.data.product_count}{' '}
                active product
                {detail.data.product_count === 1 ? '' : 's'} — the archive
                request will be rejected by the server. Re-assign those
                products first.
              </p>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Local UI primitives — kept local so the form is self-contained and so
// the same chrome lives on the slide-over modal in AdminBrandsListPage.
// ─────────────────────────────────────────────────────────────────────────────
const Section = ({ title, description, children }) => (
  <section className="space-y-3 rounded-2xl border border-surface-200 bg-surface p-5 shadow-sm">
    <header>
      <h2 className="font-heading text-base font-semibold text-text-primary">
        {title}
      </h2>
      {description && (
        <p className="mt-0.5 text-xs text-text-secondary">{description}</p>
      )}
    </header>
    <div className="space-y-4">{children}</div>
  </section>
);

const Field = ({ label, children, hint, required }) => (
  <label className="block">
    <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-text-secondary">
      {label} {required && <span className="text-red-500">*</span>}
    </span>
    {children}
    {hint && <span className="mt-1 block text-xs text-text-secondary">{hint}</span>}
  </label>
);

const Toggle = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange({ target: { type: 'checkbox', checked: !checked } })}
    className={
      'inline-flex h-7 w-12 items-center rounded-full transition-colors ' +
      (checked ? 'bg-accent-500' : 'bg-surface-300')
    }
  >
    <span
      className={
        'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ' +
        (checked ? 'translate-x-6' : 'translate-x-1')
      }
    />
    <span className="sr-only">{label}</span>
  </button>
);

export default AdminBrandFormPage;
