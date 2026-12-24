// VendorProfilePage — the vendor's store settings: texts and pictures shoppers
// see, plus the business details and documents of the application.
//
// Vendors whose application is still open can get here too; it is where they
// send documents again.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import {
  Building2,
  Copy,
  ExternalLink,
  Eye,
  ImagePlus,
  KeyRound,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';

import DocumentUpload from '@components/common/DocumentUpload';
import { appendImage, ImagePicker, imageValue } from '@components/common/FormControls';
import FormField from '@components/common/FormField';
import PasswordForm from '@components/common/PasswordForm';
import useAuthStore from '@context/useAuthStore';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import authService from '@services/authService';
import { mapServerErrorsToForm } from '@services/axiosInstance';
import { formatDate } from '@utils/formatters';
import { BUSINESS_TYPE_LABELS } from '@utils/constants';
import { storeSettingsSchema, vendorResubmitSchema } from '@utils/validators';

import { APPLICATION_STATUS, TONE_CLASSES } from './components/applicationStatus';
import StoreHero from './components/StoreHero';

const PRIMARY_BUTTON =
  'inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60';
const PLAIN_BUTTON =
  'inline-flex items-center gap-1.5 rounded-md border border-surface-200 bg-white px-3 py-2 text-sm font-medium text-text-primary hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-60';

export default function VendorProfilePage() {
  usePageTitle('Store profile · PCCraft');
  const store = useAuthStore((s) => s.user);
  const status = store.vendor_status;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <StoreHero />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SettingsCard store={store} />
          <PicturesCard store={store} />
          <BusinessCard store={store} />
          <Card icon={KeyRound} title="Change password" subtitle="Other devices are signed out.">
            <PasswordForm />
          </Card>
        </div>
        <div className="space-y-6">
          {status === 'APPROVED' && <StoreLinkCard store={store} />}
          <ApplicationCard store={store} />
          {(status === 'REJECTED' || status === 'INFO_REQUESTED') && <ResubmitCard />}
        </div>
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, subtitle, trailing, children }) {
  return (
    <section className="rounded-2xl border border-surface-200 bg-white p-5 shadow-sm sm:p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-500">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-text-primary">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-text-secondary">{subtitle}</p>}
        </div>
        {trailing}
      </header>
      {children}
    </section>
  );
}

// ─── What shoppers read ──────────────────────────────────────────────
function SettingsCard({ store }) {
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(storeSettingsSchema),
    // Follows the store, but never over what the vendor is typing.
    values: {
      store_description: store.store_description ?? '',
      vendor_return_policy: store.vendor_return_policy ?? '',
      store_contact_email: store.store_contact_email ?? '',
      low_stock_threshold: store.low_stock_threshold ?? 5,
    },
    resetOptions: { keepDirtyValues: true },
  });

  const save = async (values) => {
    try {
      await updateProfile(values);
      reset(values);
      toast.success('Store settings saved');
    } catch (err) {
      mapServerErrorsToForm(err, setError);
    }
  };

  return (
    <Card icon={Pencil} title="Store settings" subtitle="Shoppers see these texts on your store page.">
      <form onSubmit={handleSubmit(save)} noValidate className="space-y-4">
        <FormField
          label="Store description"
          rows={5}
          error={errors.store_description?.message}
          registration={register('store_description')}
        />
        <FormField
          label="Return policy"
          rows={4}
          error={errors.vendor_return_policy?.message}
          registration={register('vendor_return_policy')}
          hint="Your own terms, shown next to PCCraft's 7-day return window."
        />
        <FormField
          label="Contact email"
          type="email"
          error={errors.store_contact_email?.message}
          registration={register('store_contact_email')}
          hint="Anyone can see it. It may differ from the email you sign in with."
        />
        <FormField
          label="Low-stock threshold"
          type="number"
          error={errors.low_stock_threshold?.message}
          registration={register('low_stock_threshold')}
          hint="Your dashboard lists products with this many left or fewer."
        />
        <div className="flex justify-end gap-2 border-t border-surface-100 pt-4">
          <button
            type="button"
            onClick={() => reset()}
            disabled={!isDirty || isSubmitting}
            className={PLAIN_BUTTON}
          >
            Undo changes
          </button>
          <button type="submit" disabled={!isDirty || isSubmitting} className={PRIMARY_BUTTON}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {isSubmitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Card>
  );
}

// ─── Logo and banner ─────────────────────────────────────────────────
function PicturesCard({ store }) {
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const [changed, setChanged] = useState({}); // { store_logo?, store_banner? }
  const [saving, setSaving] = useState(false);

  const picker = (name) => ({
    value: changed[name] ?? imageValue(store[name]),
    onChange: (image) => setChanged((prev) => ({ ...prev, [name]: image })),
  });

  const save = async () => {
    const body = new FormData();
    Object.entries(changed).forEach(([name, image]) => appendImage(body, name, image));
    setSaving(true);
    try {
      await updateProfile(body);
      setChanged({});
      toast.success('Pictures saved');
    } catch {
      // The API client has shown why.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card icon={ImagePlus} title="Logo and banner">
      <div className="grid gap-5 sm:grid-cols-2">
        <ImagePicker label="Logo" hint="Square." maxMb={5} {...picker('store_logo')} />
        <ImagePicker label="Banner" hint="Wide." maxMb={10} wide {...picker('store_banner')} />
      </div>
      {Object.keys(changed).length > 0 && (
        <div className="mt-4 flex justify-end gap-2 border-t border-surface-100 pt-4">
          <button
            type="button"
            onClick={() => setChanged({})}
            disabled={saving}
            className={PLAIN_BUTTON}
          >
            Undo changes
          </button>
          <button type="button" onClick={save} disabled={saving} className={PRIMARY_BUTTON}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
    </Card>
  );
}

// ─── What the application says (read only) ───────────────────────────
function BusinessCard({ store }) {
  const address = store.business_address ?? {};
  const rows = [
    ['Owner', store.owner_name],
    ['Business name', store.business_name],
    ['Business type', BUSINESS_TYPE_LABELS[store.business_type]],
    ['Business phone', store.business_phone],
    ['Account email', store.email],
    [
      'Business address',
      [address.street, address.city, address.district, address.postal_code]
        .filter(Boolean)
        .join(', '),
    ],
  ];

  return (
    <Card
      icon={Building2}
      title="Business"
      subtitle={
        <>
          From your application. To change these,{' '}
          <Link to={paths.help()} className="text-accent-600 underline">
            contact us
          </Link>
          .
        </>
      }
      trailing={<Lock className="h-4 w-4 text-text-secondary" aria-hidden="true" />}
    >
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-text-secondary">{label}</dt>
            <dd className="mt-0.5 break-words text-sm font-medium text-text-primary">
              {value || '—'}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

// ─── Link to the public store page ───────────────────────────────────
function StoreLinkCard({ store }) {
  const path = paths.vendorPublic(store.store_slug);
  const url = `${window.location.origin}${path}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy the link. Select it and copy it yourself.');
    }
  };

  return (
    <Card icon={ExternalLink} title="Your store page">
      <code className="block break-all rounded-md border border-surface-200 bg-surface-50 px-2.5 py-1.5 text-xs text-text-primary">
        {url}
      </code>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={copy} className={PLAIN_BUTTON}>
          <Copy className="h-4 w-4" aria-hidden="true" /> Copy link
        </button>
        <Link to={path} className={PLAIN_BUTTON}>
          <Eye className="h-4 w-4" aria-hidden="true" /> Open
        </Link>
      </div>
    </Card>
  );
}

// ─── The application and its documents ───────────────────────────────
function ApplicationCard({ store }) {
  const { icon: Icon, tone, title, body } = APPLICATION_STATUS[store.vendor_status];
  const documents = [
    ['Trade license', store.trade_license_number, store.trade_license_doc],
    // Only the end: enough to recognise the number, not to copy it.
    ['National ID (NID)', store.nid_number && `•••• ${store.nid_number.slice(-4)}`, store.nid_doc],
  ];

  return (
    <Card icon={ShieldCheck} title="Verification">
      <div role="status" className={`flex gap-2 rounded-md border p-3 ${TONE_CLASSES[tone]}`}>
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 text-sm">
          <p className="font-semibold">{title}</p>
          <p className="mt-0.5 text-text-primary">{body}</p>
          {store.rejection_reason && (
            <p className="mt-2 whitespace-pre-line text-text-primary">
              <strong>From our team:</strong> {store.rejection_reason}
            </p>
          )}
        </div>
      </div>
      <ul className="mt-4 divide-y divide-surface-100">
        {documents.map(([label, number, url]) => (
          <li key={label} className="flex items-center gap-3 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-text-secondary">{label}</p>
              <p className="truncate font-medium text-text-primary">{number || '—'}</p>
            </div>
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-accent-600 hover:underline"
              >
                View<span className="sr-only"> {label}</span>
              </a>
            ) : (
              <span className="text-xs text-text-secondary">No file</span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-text-secondary">
        Applied {formatDate(store.created_at)}
        {store.approved_at && ` · Approved ${formatDate(store.approved_at)}`}
      </p>
    </Card>
  );
}

function ResubmitCard() {
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const {
    watch,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(vendorResubmitSchema),
    defaultValues: { trade_license_doc: null, nid_doc: null },
  });

  const field = (name) => ({
    file: watch(name),
    onChange: (file) => setValue(name, file, { shouldValidate: true }),
    error: errors[name]?.message,
  });

  const send = async (values) => {
    const body = new FormData();
    Object.entries(values).forEach(([name, file]) => file && body.append(name, file));
    try {
      await authService.uploadVendorDocuments(body);
      toast.success('Sent. We will look at your application again.');
      await refreshProfile();
    } catch {
      // The API client has shown why.
    }
  };

  return (
    <Card icon={RefreshCw} title="Send documents again" subtitle="One or both of them.">
      <form onSubmit={handleSubmit(send)} noValidate className="space-y-4">
        <DocumentUpload label="Trade license" {...field('trade_license_doc')} />
        <DocumentUpload label="National ID (NID)" {...field('nid_doc')} />
        <button type="submit" disabled={isSubmitting} className={PRIMARY_BUTTON}>
          {isSubmitting ? 'Sending…' : 'Send for review'}
        </button>
      </form>
    </Card>
  );
}
