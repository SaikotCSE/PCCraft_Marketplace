// How a vendor's application stands, in the words the vendor sees.
import { AlertTriangle, Clock, ShieldCheck, XCircle } from 'lucide-react';

export const APPLICATION_STATUS = {
  PENDING: {
    icon: Clock,
    tone: 'warning',
    pill: 'Under review',
    title: 'Application under review',
    body: 'We are checking your trade license and NID. You will get an email once we have decided.',
  },
  APPROVED: {
    icon: ShieldCheck,
    tone: 'success',
    pill: 'Verified',
    title: 'Verified',
    body: 'We have checked your trade license and NID. Your store is open.',
  },
  REJECTED: {
    icon: XCircle,
    tone: 'danger',
    pill: 'Rejected',
    title: 'Application rejected',
    body: 'We could not verify your business. You can send corrected documents below.',
  },
  INFO_REQUESTED: {
    icon: AlertTriangle,
    tone: 'warning',
    pill: 'Action needed',
    title: 'More information needed',
    body: 'Please send the documents we asked for below, so that we can go on.',
  },
};

export const TONE_CLASSES = {
  warning: 'border-warning/30 bg-warning/10 text-warning-700',
  success: 'border-success/30 bg-success/10 text-success-700',
  danger: 'border-danger/30 bg-danger/10 text-danger-700',
};
