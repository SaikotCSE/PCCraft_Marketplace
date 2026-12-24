// VendorPendingPage — shown right after vendor registration and any time a
// vendor (whose status is still PENDING) lands on a dashboard route. The
// page pulls the latest status from the store so the user sees the most
// up-to-date banner without needing to refresh.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Clock, CheckCircle2, XCircle, AlertTriangle, UserCircle2 } from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import { ROUTES } from '@routes/routePaths';
import { usePageTitle } from '@/hooks/usePageTitle';
import { VENDOR_APPROVAL_STATUSES } from '@utils/constants';

const STATUS_META = {
  PENDING: {
    icon: Clock,
    color: 'text-warning-700',
    bg: 'border-warning/30 bg-warning/5',
    title: 'Your application is under review',
    body: 'Our team verifies trade licenses and NIDs within 2 business days. We will email you once a decision is made.',
  },
  APPROVED: {
    icon: CheckCircle2,
    color: 'text-success-700',
    bg: 'border-success/30 bg-success/5',
    title: "You're approved!",
    body: 'Your storefront is now active. Head to your dashboard to add products.',
  },
  REJECTED: {
    icon: XCircle,
    color: 'text-danger-700',
    bg: 'border-danger/30 bg-danger/5',
    title: 'Application rejected',
    body: 'You can send corrected documents from your vendor profile and we will look again.',
  },
  INFO_REQUESTED: {
    icon: AlertTriangle,
    color: 'text-warning-700',
    bg: 'border-warning/30 bg-warning/5',
    title: 'More information needed',
    body: 'Please re-upload the requested documents on your vendor profile so we can finish verification.',
  },
};

export default function VendorPendingPage() {
  usePageTitle('Application pending · PCCraft');
  const user = useAuthStore((s) => s.user);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);

  // Pull the latest status from the server so the user always sees a fresh banner.
  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const status = user?.vendor_status || VENDOR_APPROVAL_STATUSES.PENDING;
  const meta = STATUS_META[status] || STATUS_META.PENDING;
  const Icon = meta.icon;
  const approved = status === VENDOR_APPROVAL_STATUSES.APPROVED;
  const needsAnswer =
    status === VENDOR_APPROVAL_STATUSES.REJECTED ||
    status === VENDOR_APPROVAL_STATUSES.INFO_REQUESTED;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-16 text-center">
      <div
        className={`mx-auto mb-6 flex animate-pop h-16 w-16 items-center justify-center rounded-full border ${meta.bg}`}
      >
        <Icon className={`h-8 w-8 ${meta.color}`} />
      </div>

      <h1 className="text-2xl font-semibold text-text-primary">{meta.title}</h1>
      <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">{meta.body}</p>

      {needsAnswer && user?.rejection_reason && (
        <div className="mx-auto mt-4 max-w-md rounded-md border border-danger/30 bg-danger/5 p-3 text-left text-sm">
          <strong>Reason from our team:</strong> {user.rejection_reason}
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          to={ROUTES.VENDOR.PROFILE}
          className="inline-flex items-center gap-2 rounded-md border border-surface-300 px-4 py-2 text-sm font-semibold text-text-primary hover:bg-surface-100"
        >
          <UserCircle2 className="h-4 w-4" />
          Vendor profile
        </Link>
        <Link
          to={approved ? ROUTES.VENDOR.DASHBOARD : ROUTES.HOME}
          className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-600"
        >
          {approved ? 'Open the dashboard' : 'Back to home'}
        </Link>
      </div>
    </div>
  );
}
