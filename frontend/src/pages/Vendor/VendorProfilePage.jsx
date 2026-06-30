// VendorProfilePage — vendor's store profile hub.
//
// Layout (desktop): full-bleed hero with banner + logo + status pill, then
// a two-column body grid (stacks on mobile):
//
//   ┌─ Hero (banner + logo + status pill + slug + stats) ──────────────┐
//   │ Left column                    │ Right column                    │
//   │ • Account & Business (locked)  │ • Public storefront preview     │
//   │ • Storefront settings          │ • KYC status timeline           │
//   │ • Branding (logo + banner)     │ • Re-submit documents (cond.)   │
//   └────────────────────────────────┴─────────────────────────────────┘
//
// Fields the vendor submitted at registration (business name, owner
// name, business phone, address, trade-license / NID numbers) are
// shown as locked rows in the Account & Business card — re-asking for
// them in a settings form is unnecessary friction and the backend
// treats them as KYC data anyway. The editable storefront settings
// card is trimmed to fields that genuinely change after registration:
// store description, vendor return policy, store contact email, and
// the low-stock threshold.
//
// All API calls go through `authService.updateProfile` (which currently
// hits /auth/profile/ — when a dedicated /vendor/profile/ lands, the
// service layer is the only place that needs to know). Document
// resubmission uses `authService.uploadVendorDocuments` and refreshes
// the profile when the upload completes.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import {
  Store,
  Mail,
  FileText,
  Hash,
  CheckCircle2,
  Clock,
  XCircle,
  AlertTriangle,
  Save,
  RefreshCw,
  ImagePlus,
  Trash2,
  ExternalLink,
  Copy,
  Star,
  ShoppingBag,
  Calendar,
  Lock,
  Building2,
  MapPin,
  Phone,
  User,
  Hash as HashIcon,
  FileBadge,
  IdCard,
  ShieldCheck,
  Pencil,
  X,
  Upload,
  Eye,
} from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import {
  vendorStorefrontSchema,
  vendorStoreAssetsSchema,
  MAX_LOGO_BYTES,
  MAX_BANNER_BYTES,
} from '@utils/validators';
import { ROUTES, paths } from '@routes/routePaths';
import FormField from '@components/common/FormField';
import Modal from '@components/common/Modal';
import { usePageTitle } from '@/hooks/usePageTitle';
import authService from '@services/authService';
import { useUIStore } from '@context/useUIStore';

// =====================================================================
// Status & tone maps
// =====================================================================
const STATUS_META = {
  PENDING: {
    icon: Clock,
    tone: 'warning',
    title: 'Application under review',
    body:
      'We received your application. Our team verifies trade licenses and NIDs within 2 business days. We will email you once a decision is made.',
    pill: 'Under review',
  },
  APPROVED: {
    icon: ShieldCheck,
    tone: 'success',
    title: 'KYC verified',
    body:
      'Your trade license and NID were submitted during registration and verified by our team. You can view the on-file documents below.',
    pill: 'Verified',
  },
  REJECTED: {
    icon: XCircle,
    tone: 'danger',
    title: 'Application rejected',
    body:
      'Our team could not verify your business. See the reason below and re-submit corrected documents when ready.',
    pill: 'Rejected',
  },
  INFO_REQUESTED: {
    icon: AlertTriangle,
    tone: 'warning',
    title: 'More information needed',
    body: 'Please re-upload the requested documents so we can finish verifying your account.',
    pill: 'Action needed',
  },
  SUSPENDED: {
    icon: XCircle,
    tone: 'danger',
    title: 'Store suspended',
    body: 'Contact support for details. Your storefront is hidden from customers until resolved.',
    pill: 'Suspended',
  },
};

const TONE_CLASSES = {
  warning: 'border-warning/30 bg-warning/5 text-warning',
  success: 'border-success/30 bg-success/5 text-success',
  danger: 'border-danger/30 bg-danger/5 text-danger',
  info: 'border-info/30 bg-info/5 text-info',
};

const PILL_CLASSES = {
  warning: 'bg-warning/10 text-warning border-warning/30',
  success: 'bg-success/10 text-success border-success/30',
  danger: 'bg-danger/10 text-danger border-danger/30',
  info: 'bg-info/10 text-info border-info/30',
};

const LOGO_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const BANNER_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

// Human-friendly labels for the BusinessType enum — mirrored from the
// backend's `apps.accounts.models.BusinessType.choices`.
const BUSINESS_TYPE_LABELS = {
  SOLE_PROP: 'Sole proprietorship',
  PARTNERSHIP: 'Partnership',
  PVT_LTD: 'Private limited',
  OTHER: 'Other',
};

// =====================================================================
// Main page
// =====================================================================
export default function VendorProfilePage() {
  usePageTitle('Store profile · PCCraft');

  const user = useAuthStore((s) => s.user);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const currency = useUIStore((s) => s.currency);

  const [serverError, setServerError] = useState(null);
  const [resubmitting, setResubmitting] = useState(false);

  // Refresh on mount so the latest vendor fields land in `user` (the
  // backend returns a flat merged {user + vendor_profile} shape, which
  // `useAuthStore.setUser` shallow-merges onto `user`). The page reads
  // every vendor field off `user` directly — there is no nested
  // `vendor_meta` key anywhere on the backend.
  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const meta = user || {};
  const status = meta.status || 'PENDING';
  const banner = STATUS_META[status] || STATUS_META.PENDING;
  const BannerIcon = banner.icon;

  const publicHref = meta.store_slug ? paths.vendorPublic(meta.store_slug) : null;
  const joined = useMemo(() => formatDate(meta.created_at), [meta.created_at]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* ─── Hero header ─────────────────────────────────────────── */}
      <HeroHeader
        meta={meta}
        status={status}
        banner={banner}
        BannerIcon={BannerIcon}
        publicHref={publicHref}
        joined={joined}
      />

      {/* ─── Body grid ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left column */}
        <div className="space-y-6 lg:col-span-2">
          <AccountBusinessCard user={user} meta={meta} />
          <StorefrontSettingsCard
            defaults={meta}
            onSubmit={async (values) => {
              setServerError(null);
              try {
                await updateProfile(values);
                toast.success('Store settings saved.');
              } catch (err) {
                const apiError = err.response?.data?.error;
                toast.error(apiError?.message || 'Could not save store settings.');
                setServerError(apiError?.message || 'Could not save store settings.');
              }
            }}
          />
          <BrandingCard
            defaults={meta}
            onSaved={async () => {
              await refreshProfile();
            }}
            onError={(msg) => setServerError(msg)}
          />
        </div>

        {/* Right column */}
        <div className="space-y-6">
          <StorefrontPreviewCard
            meta={meta}
            publicHref={publicHref}
            currency={currency}
          />
          <KycTimelineCard
            meta={meta}
            status={status}
            banner={banner}
            BannerIcon={BannerIcon}
          />
          {(status === 'REJECTED' || status === 'INFO_REQUESTED') && (
            <ResubmitCard
              submitting={resubmitting}
              onSubmit={async (values) => {
                setResubmitting(true);
                setServerError(null);
                try {
                  const fd = new FormData();
                  if (values.trade_license_doc) fd.append('trade_license_doc', values.trade_license_doc);
                  if (values.nid_doc) fd.append('nid_doc', values.nid_doc);
                  await authService.uploadVendorDocuments(fd);
                  toast.success('Documents submitted. We will re-review shortly.');
                  await refreshProfile();
                } catch (err) {
                  const apiError = err.response?.data?.error;
                  const msg = apiError?.message || 'Submission failed.';
                  toast.error(msg);
                  setServerError(msg);
                } finally {
                  setResubmitting(false);
                }
              }}
              serverError={serverError}
            />
          )}
        </div>
      </div>

      <p className="pt-2 text-center text-sm text-text-secondary">
        Need to change something else?{' '}
        <Link to={ROUTES.HOME} className="text-accent-500 hover:underline">
          Back to home
        </Link>
      </p>
    </div>
  );
}

// =====================================================================
// Hero header
// =====================================================================
function HeroHeader({ meta, status, banner, BannerIcon, publicHref, joined }) {
  const StatusPillIcon = banner.icon;
  return (
    <section className="relative overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
      {/* Banner background with logo overlaid on top */}
      <div className="relative h-40 w-full bg-gradient-to-br from-accent-500/15 via-accent-500/5 to-surface-100 sm:h-48">
        {meta.store_banner ? (
          <img
            src={meta.store_banner}
            alt={`${meta.store_name || 'Store'} banner`}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-black/0 to-black/0" />

        {/* Logo sits ON TOP of the banner (absolute, centered horizontally,
            anchored to the bottom edge so it overlaps the banner→body seam). */}
        <div className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2 translate-y-1/2 sm:left-7 sm:translate-x-0">
          <div className="flex h-24 w-24 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg ring-1 ring-surface-200 sm:h-28 sm:w-28">
            {meta.store_logo ? (
              <img
                src={meta.store_logo}
                alt={`${meta.store_name || 'Store'} logo`}
                className="h-full w-full object-cover"
              />
            ) : (
              <Store className="h-10 w-10 text-text-secondary" aria-hidden="true" />
            )}
          </div>
        </div>
      </div>

      <div className="px-5 pb-6 pt-2 sm:px-7 sm:pb-7 sm:pl-44 sm:pt-2">
        {/* Store name + status pill row.
            The pl-44 / pt-16 / sm:pt-20 carves out space so the overlapping
            logo never collides with the title or status pill. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold text-text-primary sm:text-3xl">
              {meta.store_name || meta.business_name || 'Your store'}
            </h1>
            {publicHref ? (
              <a
                href={publicHref}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-sm text-text-secondary hover:text-accent-500"
              >
                <span className="truncate">/vendors/{meta.store_slug}</span>
                <ExternalLink className="h-3.5 w-3.5 flex-shrink-0" />
              </a>
            ) : (
              <p className="mt-1 text-sm text-text-secondary">Public slug pending</p>
            )}
          </div>

          <span
            className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${PILL_CLASSES[banner.tone]}`}
          >
            <StatusPillIcon className="h-3.5 w-3.5" />
            {banner.pill}
          </span>
        </div>

        {/* Quick stats row */}
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            icon={Star}
            label="Rating"
            value={
              <span className="flex items-baseline gap-1">
                {Number(meta.average_rating || 0).toFixed(2)}
                <span className="text-xs font-normal text-text-secondary">
                  ({meta.total_reviews || 0})
                </span>
              </span>
            }
          />
          <StatTile
            icon={ShoppingBag}
            label="Lifetime sales"
            value={`${Number(meta.total_sales || 0).toLocaleString()} units`}
          />
          <StatTile
            icon={Calendar}
            label="Joined"
            value={joined || '—'}
          />
          <StatTile
            icon={ShieldCheck}
            label="KYC"
            value={status === 'APPROVED' ? 'Verified' : status === 'PENDING' ? 'In review' : status}
          />
        </dl>
      </div>
    </section>
  );
}

function StatTile({ icon: Icon, label, value }) {
  return (
    <div className="rounded-lg border border-surface-200 bg-surface-50 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold text-text-primary">{value}</dd>
    </div>
  );
}

// =====================================================================
// Card chrome — small wrapper that gives every card the same frame
// =====================================================================
function Card({ children, className = '' }) {
  return (
    <section
      className={`rounded-2xl border border-surface-200 bg-white p-5 shadow-sm sm:p-6 ${className}`}
    >
      {children}
    </section>
  );
}

function CardHeader({ icon: Icon, title, subtitle, trailing }) {
  return (
    <header className="mb-4 flex items-start gap-3">
      {Icon ? (
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-500">
          <Icon className="h-5 w-5" />
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-text-primary">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-sm text-text-secondary">{subtitle}</p> : null}
      </div>
      {trailing}
    </header>
  );
}

// =====================================================================
// Account & Business (read-only)
// =====================================================================
function AccountBusinessCard({ user, meta }) {
  const businessType = BUSINESS_TYPE_LABELS[meta.business_type] || meta.business_type || '—';
  const address = formatAddress(meta.business_address);

  return (
    <Card>
      <CardHeader
        icon={Building2}
        title="Account & business"
        subtitle="These details were submitted during registration. Contact support to make changes."
        trailing={
          <span className="hidden items-center gap-1 rounded-full border border-surface-200 bg-surface-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-secondary sm:inline-flex">
            <Lock className="h-3 w-3" />
            Locked
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <ReadOnlyRow icon={User} label="Owner name" value={meta.owner_name} />
        <ReadOnlyRow icon={Building2} label="Business name" value={meta.business_name} />
        <ReadOnlyRow
          icon={FileBadge}
          label="Business type"
          value={businessType}
        />
        <ReadOnlyRow
          icon={Phone}
          label="Business phone"
          value={meta.business_phone || '—'}
        />
        <ReadOnlyRow
          icon={Mail}
          label="Account email"
          value={user?.email || meta.user_email || '—'}
        />
        <ReadOnlyRow
          icon={MapPin}
          label="Business address"
          value={address}
          multiline
        />
        <ReadOnlyRow
          icon={HashIcon}
          label="Trade license"
          value={meta.trade_license_number || '—'}
        />
        <ReadOnlyRow
          icon={IdCard}
          label="NID"
          value={meta.nid_number ? maskId(meta.nid_number) : '—'}
        />
      </div>
    </Card>
  );
}

function ReadOnlyRow({ icon: Icon, label, value, multiline = false }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-surface-200/70 bg-surface-50 px-3 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-text-secondary" />
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
          {label}
        </p>
        <p
          className={`mt-0.5 text-sm text-text-primary ${
            multiline ? 'whitespace-pre-line' : 'truncate'
          }`}
        >
          {value || '—'}
        </p>
      </div>
    </div>
  );
}

// =====================================================================
// Storefront settings (editable)
// =====================================================================
function StorefrontSettingsCard({ defaults, onSubmit }) {
  const storefrontSchema = useMemo(
    () =>
      vendorStorefrontSchema.pick({
        store_description: true,
        store_contact_email: true,
        vendor_return_policy: true,
        low_stock_threshold: true,
      }),
    [],
  );

  const initial = useMemo(
    () => ({
      store_description: defaults.store_description || '',
      store_contact_email: defaults.store_contact_email || '',
      vendor_return_policy: defaults.vendor_return_policy || '',
      low_stock_threshold: defaults.low_stock_threshold ?? 5,
    }),
    [defaults],
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    reset,
  } = useForm({
    resolver: zodResolver(storefrontSchema),
    defaultValues: initial,
  });

  useEffect(() => {
    reset(initial);
  }, [initial, reset]);

  const busy = isSubmitting;

  return (
    <Card>
      <CardHeader
        icon={Pencil}
        title="Storefront settings"
        subtitle="Tell customers what makes your store unique. Changes apply to your public storefront."
      />

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <FormField
          label="Store description"
          error={errors.store_description?.message}
          registration={register('store_description')}
          hint="Plain text; line breaks are preserved. Markdown is rendered on the storefront."
          leadingIcon={<FileText className="h-4 w-4" />}
        />

        <FormField
          label="Return policy"
          error={errors.vendor_return_policy?.message}
          registration={register('vendor_return_policy')}
          hint="Leave blank to use the platform default. Customers trust clear, specific terms."
          leadingIcon={<FileText className="h-4 w-4" />}
        />

        <FormField
          label="Store contact email"
          type="email"
          error={errors.store_contact_email?.message}
          registration={register('store_contact_email')}
          hint="Shown on your storefront for customer support (separate from your account email)."
          autoComplete="email"
          leadingIcon={<Mail className="h-4 w-4" />}
        />

        <FormField
          label="Low-stock threshold"
          type="number"
          error={errors.low_stock_threshold?.message}
          registration={register('low_stock_threshold', { valueAsNumber: true })}
          hint="We'll alert you when any product drops below this count. Platform default: 5."
          leadingIcon={<Hash className="h-4 w-4" />}
        />

        <div className="flex items-center justify-end gap-2 border-t border-surface-100 pt-4">
          <button
            type="button"
            onClick={() => reset(initial)}
            disabled={!isDirty || busy}
            className="inline-flex items-center gap-2 rounded-md border border-surface-200 bg-white px-3 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Reset
          </button>
          <button
            type="submit"
            disabled={!isDirty || busy}
            className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {busy ? 'Saving…' : 'Save storefront'}
          </button>
        </div>
      </form>
    </Card>
  );
}

// =====================================================================
// Branding (logo + banner in one panel)
//
// UX: the BrandingCard on the page stays calm by default — just two
// thumbnails (or empty states) and a single "Edit branding" button.
// Clicking the button opens a Modal containing the upload form, so the
// inline card never feels busy. Inside the modal the vendor can pick
// new files (replace the existing ones) or click "Remove" to clear an
// asset server-side. Both "Remove" actions send an explicit empty
// FormData field, which the backend's `_ClearableImageField` maps to
// `NULL` on the model.
//
// The modal closes automatically on success; canceling (or pressing
// Esc / clicking the backdrop) discards every staged change.
// =====================================================================
function BrandingCard({ defaults, onSaved, onError }) {
  const [logoFile, setLogoFile] = useState(null);
  const [bannerFile, setBannerFile] = useState(null);
  // `clearLogo` / `clearBanner` mark an asset for deletion on the next
  // submit. They survive across a file pick (you can replace a logo
  // after queuing its removal — the upload wins on submit and the
  // removal is dropped).
  const [logoCleared, setLogoCleared] = useState(false);
  const [bannerCleared, setBannerCleared] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState(null);
  const [open, setOpen] = useState(false);

  // Open the modal with a fresh slate so a previous session's
  // selections don't leak across re-opens. `defaults.*` is the
  // canonical "current" state.
  const openModal = () => {
    setLogoFile(null);
    setBannerFile(null);
    setLogoCleared(false);
    setBannerCleared(false);
    setLocalError(null);
    setOpen(true);
  };
  const closeModal = () => {
    if (submitting) return; // don't drop a save in flight
    setOpen(false);
  };

  const validateFile = (file, kind, maxBytes, mimes) => {
    if (!file) return null;
    if (file.size > maxBytes) {
      return `${kind} must be ${maxBytes / (1024 * 1024)} MB or smaller.`;
    }
    if (!mimes.includes(file.type)) {
      return `${kind} must be a JPG, PNG, or WEBP image.`;
    }
    return null;
  };

  const onPickFile = (setFile, setCleared, kind, maxBytes, mimes) =>
    (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const err = validateFile(file, kind, maxBytes, mimes);
      if (err) {
        setLocalError(err);
        return;
      }
      setLocalError(null);
      setFile(file);
      // Picked a file → drop any queued removal for the same slot.
      setCleared(false);
    };

  const queueClear = (setFile, setCleared) => () => {
    setFile(null);
    setCleared(true);
    setLocalError(null);
  };

  // Compute the preview shown inside the modal. Order of preference:
  //   1. newly-picked `file` (rendered as data URL via FileReader)
  //   2. the canonical server URL from `defaults`
  //   3. null (triggers the empty-state UI)
  const [logoDataUrl, setLogoDataUrl] = useState(null);
  const [bannerDataUrl, setBannerDataUrl] = useState(null);
  useEffect(() => {
    if (!logoFile) {
      setLogoDataUrl(null);
      return undefined;
    }
    const reader = new FileReader();
    reader.onload = (e) => setLogoDataUrl(e.target?.result || null);
    reader.readAsDataURL(logoFile);
    return () => reader.onload = null;
  }, [logoFile]);
  useEffect(() => {
    if (!bannerFile) {
      setBannerDataUrl(null);
      return undefined;
    }
    const reader = new FileReader();
    reader.onload = (e) => setBannerDataUrl(e.target?.result || null);
    reader.readAsDataURL(bannerFile);
    return () => reader.onload = null;
  }, [bannerFile]);

  const logoPreview = logoDataUrl || (!logoCleared ? defaults.store_logo || '' : '');
  const bannerPreview = bannerDataUrl || (!bannerCleared ? defaults.store_banner || '' : '');

  const submit = async (event) => {
    event.preventDefault();
    setLocalError(null);

    // Build the payload, then mirror it through Zod's schema so client
    // and server rules stay in lockstep.
    const payload = {};
    if (logoFile) payload.store_logo = logoFile;
    else if (logoCleared) payload.store_logo_clear = true;
    if (bannerFile) payload.store_banner = bannerFile;
    else if (bannerCleared) payload.store_banner_clear = true;

    if (Object.keys(payload).length === 0) {
      toast('No changes to save.', { icon: 'ℹ️' });
      setOpen(false);
      return;
    }
    // Client-side schema validation — only the file keys go through
    // the schema (the `_clear` markers are stripped below).
    const schemaPayload = {
      ...(payload.store_logo instanceof File ? { store_logo: payload.store_logo } : {}),
      ...(payload.store_banner instanceof File ? { store_banner: payload.store_banner } : {}),
    };
    if (Object.keys(schemaPayload).length > 0) {
      const parsed = vendorStoreAssetsSchema.safeParse(schemaPayload);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        setLocalError(first?.message || 'Invalid file.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      // For uploads: append the file under the canonical field name.
      // For clears: append an empty string under the same name; the
      // backend's `_ClearableImageField` converts that to `None`.
      if (payload.store_logo instanceof File) fd.append('store_logo', payload.store_logo);
      else if (payload.store_logo_clear) fd.append('store_logo', '');
      if (payload.store_banner instanceof File) fd.append('store_banner', payload.store_banner);
      else if (payload.store_banner_clear) fd.append('store_banner', '');

      await authService.updateProfile(fd);
      toast.success('Branding updated.');
      setOpen(false);
      setLogoFile(null);
      setBannerFile(null);
      setLogoCleared(false);
      setBannerCleared(false);
      if (onSaved) await onSaved();
    } catch (err) {
      const apiError = err.response?.data?.error;
      const message = apiError?.message || 'Could not save branding.';
      setLocalError(message);
      if (onError) onError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const hasAnyAsset = Boolean(defaults.store_logo || defaults.store_banner);
  const hasChanges = Boolean(
    logoFile || bannerFile || logoCleared || bannerCleared,
  );

  return (
    <>
      <Card>
        <CardHeader
          icon={ImagePlus}
          title="Branding"
          subtitle="Logo and banner appear on your public storefront. JPG, PNG, or WEBP."
          trailing={
            <button
              type="button"
              onClick={openModal}
              className="inline-flex items-center gap-1.5 rounded-md border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-text-primary transition hover:bg-surface-50"
            >
              <Pencil className="h-3.5 w-3.5" />
              {hasAnyAsset ? 'Edit branding' : 'Add branding'}
            </button>
          }
        />

        {/* Status row — the live previews live in the hero header
            at the top of this page, so showing them again here would
            just duplicate them. We expose only whether each asset is
            set, and the "Edit branding" button opens the modal for
            changes. */}
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-text-secondary">
          <li className="flex items-center gap-1.5">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                defaults.store_logo ? 'bg-success' : 'bg-surface-300'
              }`}
              aria-hidden="true"
            />
            Logo {defaults.store_logo ? 'uploaded' : 'not set'}
          </li>
          <li className="flex items-center gap-1.5">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                defaults.store_banner ? 'bg-success' : 'bg-surface-300'
              }`}
              aria-hidden="true"
            />
            Banner {defaults.store_banner ? 'uploaded' : 'not set'}
          </li>
        </ul>
      </Card>

      <Modal
        open={open}
        onClose={closeModal}
        title="Branding"
        size="lg"
        contentClassName="px-5 py-4"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeModal}
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-md border border-surface-200 bg-white px-4 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="vendor-branding-form"
              disabled={!hasChanges || submitting}
              className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {submitting ? 'Saving…' : 'Save branding'}
            </button>
          </div>
        }
      >
        <form id="vendor-branding-form" onSubmit={submit} noValidate className="space-y-5">
          <p className="text-sm text-text-secondary">
            Pick a new logo or banner, or remove one entirely. JPG, PNG, or WEBP.
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[200px,1fr]">
            <AssetTile
              label="Store logo"
              sublabel={`Square · up to ${MAX_LOGO_BYTES / (1024 * 1024)} MB`}
              shape="square"
              preview={logoPreview || undefined}
              file={logoFile}
              onPick={onPickFile(setLogoFile, setLogoCleared, 'Logo', MAX_LOGO_BYTES, LOGO_MIMES)}
              onClear={queueClear(setLogoFile, setLogoCleared)}
              inputId="vendor-profile-logo-input"
            />
            <AssetTile
              label="Store banner"
              sublabel={`Wide ratio · up to ${MAX_BANNER_BYTES / (1024 * 1024)} MB`}
              shape="wide"
              preview={bannerPreview || undefined}
              file={bannerFile}
              onPick={onPickFile(setBannerFile, setBannerCleared, 'Banner', MAX_BANNER_BYTES, BANNER_MIMES)}
              onClear={queueClear(setBannerFile, setBannerCleared)}
              inputId="vendor-profile-banner-input"
            />
          </div>

          {localError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <span>{localError}</span>
            </div>
          )}
        </form>
      </Modal>
    </>
  );
}

function AssetTile({ label, sublabel, shape, preview, file, onPick, onClear, inputId }) {
  const isWide = shape === 'wide';
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-text-primary">{label}</p>
      <div
        className={`group relative overflow-hidden rounded-lg border border-dashed border-surface-300 bg-surface-50 ${
          isWide ? 'h-32' : 'h-32'
        }`}
      >
        {preview ? (
          <img
            src={preview}
            alt={`${label} preview`}
            className={`h-full w-full ${isWide ? 'object-cover' : 'object-contain p-2'}`}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-text-secondary">
            <Upload className="h-5 w-5" />
            <span className="text-xs">No {label.toLowerCase()} yet</span>
          </div>
        )}
        {/* Hover overlay */}
        <label
          htmlFor={inputId}
          className="absolute inset-0 flex cursor-pointer items-center justify-center gap-1.5 bg-black/0 text-xs font-medium text-white opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100"
        >
          <Upload className="h-3.5 w-3.5" />
          {file ? 'Replace file' : 'Choose file'}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={onPick}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <p className="truncate text-xs text-text-secondary">
          {file ? `${file.name} (${(file.size / 1024).toFixed(0)} KB)` : sublabel}
        </p>
        {(file || preview) && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded text-xs font-medium text-text-secondary hover:text-danger"
          >
            <Trash2 className="h-3 w-3" />
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

// =====================================================================
// Public storefront preview
// =====================================================================
function StorefrontPreviewCard({ meta, publicHref, currency }) {
  const [copied, setCopied] = useState(false);
  const storeSlug = meta.store_slug || '';

  const handleCopy = async () => {
    if (!publicHref) return;
    try {
      await navigator.clipboard.writeText(publicHref);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  return (
    <Card>
      <CardHeader
        icon={ExternalLink}
        title="Public storefront"
        subtitle="How customers find you on PCCraft."
      />

      <div className="space-y-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
            Store URL
          </p>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-surface-200 bg-surface-50 px-2.5 py-1.5 text-xs text-text-primary">
              {publicHref || '— pending slug —'}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!publicHref}
              className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-surface-200 bg-white px-2 py-1.5 text-xs font-medium text-text-primary transition hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        {publicHref ? (
          <a
            href={publicHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-surface-200 bg-white px-3 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-50"
          >
            <ExternalLink className="h-4 w-4" />
            Open storefront
          </a>
        ) : null}

        {meta.is_featured ? (
          <div className="flex items-center gap-1.5 rounded-md border border-accent-200 bg-accent-50 px-3 py-2 text-xs font-medium text-accent-700">
            <Star className="h-3.5 w-3.5" />
            Featured vendor
          </div>
        ) : null}

        <dl className="grid grid-cols-2 gap-2 border-t border-surface-100 pt-3 text-sm">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
              Rating
            </dt>
            <dd className="font-semibold text-text-primary">
              {Number(meta.average_rating || 0).toFixed(2)} ★
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
              Reviews
            </dt>
            <dd className="font-semibold text-text-primary">
              {Number(meta.total_reviews || 0).toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
              Sales
            </dt>
            <dd className="font-semibold text-text-primary">
              {Number(meta.total_sales || 0).toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
              Currency
            </dt>
            <dd className="font-semibold text-text-primary">{currency || 'BDT'}</dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

// =====================================================================
// KYC status (verification + submitted documents + timeline)
// =====================================================================
//
// The card puts the "Verified" state front-and-centre because every
// signed-in vendor has been approved by an admin (gate in
// accounts.services / signup flow). It still surfaces the trade
// license and NID that were uploaded during registration — the same
// URL fields the admin queue uses — so the vendor can confirm what's
// on file and download them if needed.
function KycTimelineCard({ meta, status, banner, BannerIcon }) {
  const submittedAt = meta.created_at ? formatDate(meta.created_at) : null;
  const reviewedAt = meta.approved_at ? formatDate(meta.approved_at) : null;
  const isDone = status === 'APPROVED';
  const isFailed = status === 'REJECTED';
  const needsAction = status === 'INFO_REQUESTED';

  const docs = [
    {
      key: 'trade_license',
      label: 'Trade license',
      number: meta.trade_license_number || '—',
      url: meta.trade_license_doc,
      icon: FileBadge,
    },
    {
      key: 'nid',
      label: 'National ID (NID)',
      number: meta.nid_number || '—',
      url: meta.nid_doc,
      icon: IdCard,
    },
  ];

  return (
    <Card>
      <CardHeader
        icon={ShieldCheck}
        title="KYC verification"
        subtitle={
          isDone
            ? 'Your account is verified and your store is live.'
            : 'Your application status and on-file documents.'
        }
      />

      {/* Status banner */}
      <div
        role="status"
        className={`mb-4 flex gap-2 rounded-md border p-3 text-sm ${TONE_CLASSES[banner.tone]}`}
      >
        <BannerIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{banner.title}</p>
          {isFailed && meta.rejection_reason ? (
            <p className="mt-1 rounded border border-danger/40 bg-white/70 p-2 text-xs text-text-primary">
              <strong>Reason:</strong> {meta.rejection_reason}
            </p>
          ) : (
            <p className="mt-0.5 text-xs opacity-90">{banner.body}</p>
          )}
        </div>
      </div>

      {/* Submitted KYC documents */}
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
        Submitted during registration
      </p>
      <ul className="space-y-2">
        {docs.map(({ key, label, number, url, icon: Icon }) => {
          const numberText =
            key === 'nid' && number !== '—' ? maskId(number) : number;
          return (
            <li
              key={key}
              className="flex items-center gap-3 rounded-lg border border-surface-200/70 bg-surface-50 px-3 py-2.5"
            >
              <Icon className="h-4 w-4 flex-shrink-0 text-text-secondary" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
                  {label}
                </p>
                <p
                  className="mt-0.5 truncate text-sm text-text-primary"
                  title={number}
                >
                  {numberText || '—'}
                </p>
              </div>
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-surface-200 bg-white px-2.5 py-1 text-xs font-medium text-text-primary hover:bg-surface-50"
                  aria-label={`Open ${label} document`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  View
                </a>
              ) : (
                <span className="flex-shrink-0 text-xs text-text-secondary">
                  On file with admin
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {/* Compact timeline */}
      <p className="mb-2 mt-5 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
        Application timeline
      </p>
      <ol className="space-y-3">
        <TimelineStep
          done
          icon={FileText}
          label="Application submitted"
          meta={submittedAt ? `on ${submittedAt}` : '—'}
        />
        <TimelineStep
          done={isDone}
          active={!isDone && !isFailed}
          icon={Clock}
          label="Review"
          meta={
            isDone
              ? 'Reviewed by our team'
              : isFailed
                ? 'Review complete'
                : 'Documents under review'
          }
        />
        <TimelineStep
          done={isDone}
          failed={isFailed}
          needsAction={needsAction}
          icon={isDone ? CheckCircle2 : isFailed ? XCircle : needsAction ? AlertTriangle : Clock}
          label={
            isDone
              ? 'Approved'
              : isFailed
                ? 'Rejected'
                : needsAction
                  ? 'Action needed'
                  : 'Pending decision'
          }
          meta={reviewedAt ? `on ${reviewedAt}` : '—'}
          isLast
        />
      </ol>
    </Card>
  );
}

function TimelineStep({
  index,
  active,
  done,
  failed,
  needsAction,
  icon: Icon,
  label,
  meta,
  isLast = false,
}) {
  const stateClass = failed
    ? 'bg-danger/10 text-danger border-danger/30'
    : needsAction
      ? 'bg-warning/10 text-warning border-warning/30'
      : done
        ? 'bg-success/10 text-success border-success/30'
        : active
          ? 'bg-accent-50 text-accent-600 border-accent-200'
          : 'bg-surface-100 text-text-secondary border-surface-200';

  return (
    <li className="relative flex gap-3">
      <div className="flex flex-col items-center">
        <div
          className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border ${stateClass}`}
        >
          <Icon className="h-4 w-4" />
        </div>
        {!isLast ? (
          <div className="mt-1 w-px flex-1 bg-surface-200" aria-hidden="true" />
        ) : null}
      </div>
      <div className="min-w-0 flex-1 pb-3">
        <p
          className={`text-sm font-medium ${
            done || failed || needsAction ? 'text-text-primary' : 'text-text-secondary'
          }`}
        >
          {label}
        </p>
        <p className="mt-0.5 text-xs text-text-secondary">{meta}</p>
      </div>
    </li>
  );
}

// =====================================================================
// Resubmit documents card (only REJECTED / INFO_REQUESTED)
// =====================================================================
function ResubmitCard({ onSubmit, submitting, serverError }) {
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm({
    defaultValues: { trade_license_doc: null, nid_doc: null },
  });

  // Custom dropzone needs setValue — RHF's `register` onChange path
  // reads the registered ref's `.files` and misses drops.
  const handleFileChange = (name, file) => {
    if (!name) return;
    setValue(name, file, { shouldValidate: true, shouldDirty: true });
  };

  const submit = async (values) => {
    await onSubmit(values);
    reset();
  };

  return (
    <Card>
      <CardHeader
        icon={RefreshCw}
        title="Re-submit documents"
        subtitle="Upload at least one updated document. We will re-review within 1 business day."
      />

      <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
        <DocumentDropzone
          label="Trade license (optional)"
          hint="PDF, JPG, PNG, or WEBP — up to 5 MB"
          error={errors.trade_license_doc?.message}
          registration={register('trade_license_doc')}
          onFileChange={handleFileChange}
        />
        <DocumentDropzone
          label="NID (optional)"
          hint="PDF, JPG, PNG, or WEBP — up to 5 MB"
          error={errors.nid_doc?.message}
          registration={register('nid_doc')}
          onFileChange={handleFileChange}
        />

        {serverError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-surface-100 pt-4">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {submitting ? 'Submitting…' : 'Submit documents'}
          </button>
        </div>
      </form>
    </Card>
  );
}

// Small custom dropzone that surfaces the file name + a Remove action
// instead of a bare input. Reuses RHF registration for validation.
function DocumentDropzone({ label, hint, error, registration, onFileChange }) {
  const [file, setFile] = useState(null);
  const inputId = `resubmit-${label.replace(/[^a-z]+/gi, '-').toLowerCase()}`;

  const onChange = (e) => {
    const picked = e.target.files?.[0] || null;
    setFile(picked);
    onFileChange(registration.name, picked);
  };

  const clear = () => {
    setFile(null);
    onFileChange(registration.name, null);
  };

  return (
    <div>
      <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-text-primary">
        {label}
      </label>
      <div
        className={`flex items-center gap-3 rounded-md border border-dashed bg-surface-50 px-3 py-2.5 ${
          error ? 'border-danger' : 'border-surface-300'
        }`}
      >
        <Upload className="h-4 w-4 flex-shrink-0 text-text-secondary" />
        <div className="min-w-0 flex-1">
          {file ? (
            <p className="truncate text-sm text-text-primary">{file.name}</p>
          ) : (
            <p className="text-sm text-text-secondary">{hint}</p>
          )}
        </div>
        {file ? (
          <button
            type="button"
            onClick={clear}
            className="inline-flex items-center gap-1 rounded text-xs font-medium text-text-secondary hover:text-danger"
          >
            <X className="h-3.5 w-3.5" />
            Remove
          </button>
        ) : (
          <label
            htmlFor={inputId}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-surface-200 bg-white px-2.5 py-1 text-xs font-medium text-text-primary hover:bg-surface-100"
          >
            <Upload className="h-3.5 w-3.5" />
            Choose file
          </label>
        )}
        <input
          id={inputId}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          {...registration}
          onChange={onChange}
        />
      </div>
      {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
    </div>
  );
}

// =====================================================================
// Helpers
// =====================================================================
function formatAddress(addr) {
  if (!addr || typeof addr !== 'object') return '—';
  const parts = [addr.street, addr.city, addr.district, addr.postal_code]
    .map((p) => (p || '').toString().trim())
    .filter(Boolean);
  return parts.length ? parts.join(', ') : '—';
}

function maskId(value) {
  if (!value) return '—';
  const str = String(value);
  if (str.length <= 4) return str;
  return `•••• ${str.slice(-4)}`;
}

function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
