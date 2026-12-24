// ProfilePage — authenticated user's account settings.
//
// Layout:
//   1. Identity hero  — avatar, name, email, role + status pills
//   2. Tab strip       — Profile | Password
//   3. Active tab body — form card with sectioned groups
//   4. Account meta    — quick facts (member since, role, account id)
//
// All data is sourced from useAuthStore so the navbar reflects changes
// the moment a PATCH succeeds. Errors render inline beneath each field.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import {
  User,
  Phone,
  Calendar,
  Mail,
  Save,
  CheckCircle2,
  Shield,
  AtSign,
  Cake,
  IdCard,
  CalendarClock,
  LogOut,
  KeyRound,
  UserCircle2,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  Star,
  Home,
  Building2,
} from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import { useAddresses } from '@hooks/useAddresses';
import { mapServerErrorsToForm } from '@services/axiosInstance';
import { formatDate, initialsOf } from '@utils/formatters';
import { profileUpdateSchema } from '@utils/validators';
import FormField from '@components/common/FormField';
import PasswordForm from '@components/common/PasswordForm';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import AddressFormModal from '@components/orders/AddressFormModal';
import ConfirmDialog from '@components/common/ConfirmDialog';
import { usePageTitle } from '@/hooks/usePageTitle';
import { cn } from '@utils/cn';

const GENDERS = [
  { value: '', label: 'Select gender' },
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to say' },
];

const TABS = [
  { id: 'profile', label: 'Profile', icon: UserCircle2 },
  { id: 'addresses', label: 'Addresses', icon: MapPin },
  { id: 'password', label: 'Password', icon: KeyRound },
];

// ─── Helpers ─────────────────────────────────────────────────────────
const ROLE_TONE = {
  customer: { label: 'Customer', tone: 'accent' },
  vendor: { label: 'Vendor', tone: 'info' },
  admin: { label: 'Administrator', tone: 'warning' },
};

const TONE_STYLES = {
  accent: 'bg-accent-500/10 text-accent-600 ring-accent-500/20',
  info: 'bg-info/10 text-info-700 ring-info/20',
  warning: 'bg-warning/10 text-warning-700 ring-warning/20',
  success: 'bg-success/10 text-success-700 ring-success/20',
  danger: 'bg-danger/10 text-danger-700 ring-danger/20',
  neutral: 'bg-surface-100 text-text-secondary ring-surface-300',
};

function Pill({ tone = 'neutral', children, icon: Icon }) {
  const dotTone = {
    accent: 'bg-accent-500',
    info: 'bg-info',
    warning: 'bg-warning',
    success: 'bg-success',
    danger: 'bg-danger',
    neutral: 'bg-text-secondary',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
        TONE_STYLES[tone],
      )}
    >
      {Icon ? <Icon className="h-3.5 w-3.5" /> : <span className={cn('h-1.5 w-1.5 rounded-full', dotTone[tone])} />}
      {children}
    </span>
  );
}

// ─── Page ────────────────────────────────────────────────────────────
export default function ProfilePage() {
  usePageTitle('Profile · PCCraft');
  const user = useAuthStore((s) => s.user);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const logout = useAuthStore((s) => s.logout);

  const [searchParams, setSearchParams] = useSearchParams();
  // Tab is URL-driven so checkout can deep-link to ?tab=addresses.
  const tabParam = searchParams.get('tab');
  // Only customers have orders delivered.
  const tabs = TABS.filter((t) => t.id !== 'addresses' || user?.role === 'customer');
  const tab = tabs.some((t) => t.id === tabParam) ? tabParam : 'profile';
  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'profile') {
      params.delete('tab');
    } else {
      params.set('tab', next);
    }
    setSearchParams(params, { replace: true });
  };

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const initials = useMemo(() => initialsOf(user?.full_name) || 'PC', [user?.full_name]);
  const roleMeta = ROLE_TONE[user?.role] || ROLE_TONE.customer;

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-surface-200">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:py-10">
      {/* ── Identity hero ─────────────────────────────────────────── */}
      <section className="relative mb-8 animate-pccraft-fade-up overflow-hidden rounded-md border border-surface-300 bg-white shadow-sm">
        {/* Decorative gradient strip + soft accent orb for visual depth. */}
        <div
          aria-hidden
          className="relative h-28 w-full overflow-hidden bg-gradient-to-br from-primary-800 via-primary-700 to-primary-800"
        >
          <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-accent-500/40 blur-2xl" />
          <div className="absolute left-1/3 top-2 h-2 w-2 rounded-full bg-accent-300/60" />
          <div className="absolute left-1/2 top-6 h-1.5 w-1.5 rounded-full bg-accent-300/40" />
          <div className="absolute left-2/3 bottom-4 h-1 w-1 rounded-full bg-accent-300/50" />
        </div>
        <div className="px-6 pb-6 sm:px-8">
          <div className="-mt-14 flex flex-col items-start gap-4 sm:flex-row sm:items-end sm:gap-6">
            {/* Avatar */}
            <div className="relative flex h-28 w-28 flex-shrink-0 items-center justify-center">
              <div
                aria-hidden
                className="absolute inset-0 rounded-md bg-gradient-to-br from-accent-500 to-accent-700 blur-md opacity-60"
              />
              <div className="relative flex h-full w-full items-center justify-center rounded-md border-4 border-white bg-gradient-to-br from-accent-500 via-accent-600 to-primary-800 text-3xl font-bold text-text-inverse shadow-lg">
                {initials}
              </div>
            </div>

            {/* Name + email + pills */}
            <div className="min-w-0 flex-1 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-2xl font-semibold text-text-primary">
                  {user?.full_name || 'Your account'}
                </h1>
                <Pill tone={roleMeta.tone} icon={Shield}>
                  {roleMeta.label}
                </Pill>
                <Pill tone={user?.is_verified ? 'success' : 'warning'} icon={CheckCircle2}>
                  {user?.is_verified ? 'Verified' : 'Unverified'}
                </Pill>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-text-secondary">
                <Mail className="h-3.5 w-3.5" />
                {user?.email}
              </p>
            </div>

            {/* Quick action */}
            <button
              type="button"
              onClick={async () => {
                await logout();
                toast.success('Signed out.');
              }}
              className="inline-flex items-center gap-2 rounded-md border border-surface-300 bg-white px-3 py-2 text-sm font-medium text-text-primary transition hover:border-danger hover:bg-danger/5 hover:text-danger-700"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* ── Main column: tabs + form ───────────────────────────── */}
        <div>
          <nav
            role="tablist"
            aria-label="Account settings"
            className="mb-4 inline-flex max-w-full overflow-x-auto rounded-md border border-surface-300 bg-white p-1 shadow-sm"
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'inline-flex items-center gap-2 whitespace-nowrap rounded-sm px-3 py-2 text-sm font-medium transition sm:px-4',
                    active
                      ? 'bg-gradient-to-r from-accent-500 to-accent-600 text-white shadow-sm'
                      : 'text-text-secondary hover:bg-surface-100 hover:text-text-primary',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div key={tab} className="animate-pccraft-fade-up">
            {tab === 'profile' && <ProfileForm user={user} />}
            {tab === 'addresses' && <AddressesTab />}
            {tab === 'password' && (
              <div className="rounded-md border border-surface-300 bg-white p-6 shadow-sm">
                <SectionHeader
                  title="Change password"
                  description="Other devices are signed out."
                  icon={KeyRound}
                />
                <div className="pt-6">
                  <PasswordForm />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Side column: account meta ──────────────────────────── */}
        <aside className="space-y-4">
          <div className="rounded-md border border-surface-300 bg-white p-5 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <Shield className="h-3.5 w-3.5 text-accent-500" />
              Account
            </h2>
            <dl className="space-y-3 text-sm">
              <MetaRow icon={IdCard} label="Account ID" value={user?.id ? user.id.slice(0, 8) : '—'} />
              <MetaRow icon={AtSign} label="Email" value={user?.email} />
              <MetaRow icon={User} label="Role" value={roleMeta.label} />
              <MetaRow icon={CalendarClock} label="Member since" value={formatDate(user?.date_joined)} />
              <MetaRow icon={Cake} label="Date of birth" value={formatDate(user?.date_of_birth)} />
            </dl>
          </div>

          <div className="rounded-md border border-surface-300 bg-white p-5 shadow-sm">
            <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <CheckCircle2 className="h-3.5 w-3.5 text-success-700" />
              Tips
            </h2>
            <ul className="space-y-2 text-sm text-text-secondary">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success-700" />
                Use a unique password you don&apos;t reuse elsewhere.
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success-700" />
                Keep your phone number current so vendors can reach you.
              </li>
            </ul>
          </div>
        </aside>
      </div>
      </div>
    </div>
  );
}

function MetaRow({ icon: Icon, label, value }) {
  return (
    <div>
      <dt className="flex items-center gap-3 text-xs text-text-secondary">
        <Icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
        {label}
      </dt>
      <dd className="truncate pl-7 font-medium text-text-primary">{value || '—'}</dd>
    </div>
  );
}

// ─── Profile tab ──────────────────────────────────────────────────────
function ProfileForm({ user }) {
  const updateProfile = useAuthStore((s) => s.updateProfile);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(profileUpdateSchema),
    // Follows the account, but never over what somebody is typing.
    values: {
      full_name: user?.full_name || '',
      phone: user?.phone || '',
      date_of_birth: user?.date_of_birth || '',
      gender: user?.gender || '',
    },
    resetOptions: { keepDirtyValues: true },
  });

  const onSubmit = async (values) => {
    try {
      await updateProfile({ ...values, date_of_birth: values.date_of_birth || null });
      reset(values);
      toast.success('Profile updated');
    } catch (err) {
      mapServerErrorsToForm(err, setError);
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="space-y-6 rounded-md border border-surface-300 bg-white p-6 shadow-sm"
    >
      <SectionHeader
        title="Personal details"
        description="Vendors see your name on the orders you place with them."
        icon={User}
      />

      <fieldset className="space-y-4 pt-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Full name"
            error={errors.full_name?.message}
            required
            registration={register('full_name')}
            autoComplete="name"
            leadingIcon={<User className="h-4 w-4" />}
          />

          <FormField label="Email" hint="Email is locked once an account is created.">
            <div className="flex items-center gap-2 rounded-md border border-surface-300 bg-surface-100 px-3 py-2 text-sm text-text-secondary">
              <Mail className="h-4 w-4" />
              <span className="truncate">{user?.email || '—'}</span>
            </div>
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Phone"
            type="tel"
            error={errors.phone?.message}
            registration={register('phone')}
            hint="Bangladesh number, e.g. +8801712345678"
            autoComplete="tel"
            leadingIcon={<Phone className="h-4 w-4" />}
          />

          <FormField
            label="Date of birth"
            type="date"
            error={errors.date_of_birth?.message}
            registration={register('date_of_birth')}
            leadingIcon={<Calendar className="h-4 w-4" />}
          />
        </div>

        <FormField
          label="Gender"
          error={errors.gender?.message}
          htmlFor="profile-gender"
        >
          <select id="profile-gender" {...register('gender')}>
            {GENDERS.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
        </FormField>
      </fieldset>

      <div className="flex items-center justify-between gap-3 border-t border-surface-200 pt-4">
        <p className="text-xs text-text-secondary">
          {isDirty ? 'You have unsaved changes.' : 'All changes saved.'}
        </p>
        <button
          type="submit"
          disabled={!isDirty || isSubmitting}
          className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {isSubmitting ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

function SectionHeader({ title, description, icon: Icon, trailing }) {
  return (
    <div className="flex items-start gap-3 border-b border-surface-200 pb-4">
      {Icon ? (
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/20">
          <Icon className="h-5 w-5" />
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
        {description ? (
          <p className="mt-1 text-sm text-text-secondary">{description}</p>
        ) : null}
      </div>
      {trailing ? <div className="flex-shrink-0">{trailing}</div> : null}
    </div>
  );
}

// ─── Addresses tab ────────────────────────────────────────────────────
function AddressesTab() {
  const { addresses, isPending, isError, refetch, save, remove, setDefault } = useAddresses();
  const [editing, setEditing] = useState(null); // null | { address: object|null }
  const [deleting, setDeleting] = useState(null);

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-surface-300 bg-white p-6 shadow-sm">
        <SectionHeader
          title="Shipping addresses"
          description="Save the places you ship to. We'll pre-fill the checkout with your default address and let you pick another when you order."
          icon={MapPin}
          trailing={
            <button
              type="button"
              onClick={() => setEditing({ address: null })}
              className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-accent-600"
            >
              <Plus className="h-4 w-4" />
              Add address
            </button>
          }
        />

        {isPending ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-40 animate-pulse rounded-md border border-surface-200 bg-surface-100"
              />
            ))}
          </div>
        ) : isError ? (
          <ErrorState
            className="mt-6"
            title="Could not load your addresses"
            onRetry={refetch}
          />
        ) : addresses.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={MapPin}
              title="No addresses yet"
              description="Add your first shipping address to speed up checkout."
              actionLabel="Add address"
              onAction={() => setEditing({ address: null })}
            />
          </div>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {addresses.map((addr) => (
              <AddressCard
                key={addr.id}
                address={addr}
                pending={setDefault.isPending || remove.isPending}
                onEdit={() => setEditing({ address: addr })}
                onDelete={() => setDeleting(addr)}
                onSetDefault={() =>
                  setDefault.mutate(addr.id, {
                    onSuccess: () => toast.success('Default address updated.'),
                  })
                }
              />
            ))}
          </ul>
        )}
      </div>

      <AddressFormModal
        open={Boolean(editing)}
        address={editing?.address ?? null}
        save={save}
        onClose={() => setEditing(null)}
      />

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() =>
          remove.mutate(deleting.id, {
            onSuccess: () => toast.success('Address deleted.'),
            onSettled: () => setDeleting(null),
          })
        }
        title="Delete this address?"
        description={
          deleting
            ? `${deleting.full_name} — ${deleting.street_address}, ${deleting.city}. Past orders keep the address they were sent to.`
            : ''
        }
        confirmLabel="Delete address"
        tone="danger"
        loading={remove.isPending}
      />
    </div>
  );
}

function AddressCard({ address, pending, onEdit, onDelete, onSetDefault }) {
  const Icon = (address.label || '').toLowerCase().includes('office')
    ? Building2
    : Home;

  return (
    <li className="relative rounded-md border border-surface-300 bg-surface-50 p-4 transition hover:border-accent-500/50 hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/20">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-semibold text-text-primary">
                {address.label || 'Address'}
              </p>
              {address.is_default && (
                <Pill tone="accent" icon={Star}>
                  Default
                </Pill>
              )}
            </div>
            <p className="truncate text-xs text-text-secondary">
              {address.full_name} · {address.phone}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-3 text-sm leading-relaxed text-text-primary">
        <p>{address.street_address}</p>
        {address.address_line2 ? <p>{address.address_line2}</p> : null}
        <p>
          {address.city}, {address.district}
          {address.postal_code ? ` - ${address.postal_code}` : ''}
        </p>
        <p className="text-text-secondary">{address.country}</p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-surface-200 pt-3">
        {!address.is_default && (
          <button
            type="button"
            onClick={onSetDefault}
            disabled={pending}
            className="inline-flex items-center gap-1 rounded-md border border-surface-300 bg-white px-2.5 py-1.5 text-xs font-medium text-text-primary transition hover:border-accent-500 hover:text-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Star className="h-3.5 w-3.5" />
            Set default
          </button>
        )}
        <button
          type="button"
          onClick={onEdit}
          disabled={pending}
          className="inline-flex items-center gap-1 rounded-md border border-surface-300 bg-white px-2.5 py-1.5 text-xs font-medium text-text-primary transition hover:border-accent-500 hover:text-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Pencil className="h-3.5 w-3.5" />
          Edit
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={pending}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-surface-300 bg-white px-2.5 py-1.5 text-xs font-medium text-danger-700 transition hover:border-danger hover:bg-danger/5 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </li>
  );
}
