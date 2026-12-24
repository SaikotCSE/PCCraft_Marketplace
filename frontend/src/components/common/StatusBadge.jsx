// StatusBadge — small coloured pill for order/return/payment status enums.
//
// Centralised so the colour palette for each status is defined ONCE —
// every page that shows a status badge uses this component and we can
// recolour the whole app by editing one file.
//
// No two kinds of status use the same word for something good and something
// bad, so one map covers them all.
const TONE_MAP = {
  PENDING: 'neutral',

  // orders and their items
  PENDING_PAYMENT: 'neutral',
  CONFIRMED: 'blue',
  PROCESSING: 'blue',
  SHIPPED: 'amber',
  OUT_FOR_DELIVERY: 'amber',
  DELIVERED: 'green',
  CANCELLED: 'red',
  RETURN_REQUESTED: 'violet',
  RETURNED: 'slate',

  // payments
  PAID: 'green',
  FAILED: 'red',
  REFUNDED: 'slate',

  // vendors, products, brands and categories
  ACTIVE: 'green',
  INACTIVE: 'slate',
  INFO_REQUESTED: 'amber',
  DRAFT: 'neutral',
  PAUSED: 'amber',
  HIDDEN: 'red',
  ARCHIVED: 'slate',

  // returns
  APPROVED: 'blue',
  REJECTED: 'red',
  SHIPPED_BACK: 'amber',
  RECEIVED: 'amber',
  REFUND_INITIATED: 'blue',
};

const TONE_CLASSES = {
  neutral: 'bg-surface-200 text-text-secondary',
  blue: 'bg-blue-100 text-blue-700',
  amber: 'bg-amber-100 text-amber-700',
  green: 'bg-emerald-100 text-emerald-700',
  red: 'bg-red-100 text-red-700',
  violet: 'bg-violet-100 text-violet-700',
  slate: 'bg-slate-100 text-slate-700',
};

/** Humanise UPPER_CASE enum values into Title Case labels. */
export const humanise = (raw) =>
  String(raw || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** `label` replaces the text made from the status. */
const StatusBadge = ({ status, label, className = '', size = 'md' }) => {
  const tone = TONE_MAP[status] || 'slate';
  const classes = TONE_CLASSES[tone];
  const sizeCls =
    size === 'sm' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-semibold uppercase tracking-wide ${classes} ${sizeCls} ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label || humanise(status)}
    </span>
  );
};

export default StatusBadge;