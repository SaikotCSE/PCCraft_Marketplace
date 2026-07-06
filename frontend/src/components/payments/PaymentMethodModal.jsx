// PaymentMethodModal — simulated online-gateway payment UI.
//
// Renders three different forms behind a single modal so the order
// detail page can drop in one <PaymentMethodModal /> and let the user
// complete any of bKash / Nagad / Card.  The component is intentionally
// gateway-agnostic in shape — the caller supplies:
//
//   - paymentMethod:  'BKASH' | 'NAGAD' | 'CARD'
//   - orderNumber:    e.g. "PCM-20260705-00005"
//   - amount:         string like "৳260.00"  (display only)
//   - onPaid:         (order) => void       (server-confirmed payload)
//   - onClose:        () => void
//
// The component itself owns the form state and the loading/error
// surfaces, then calls `useOrderStore.payOnline` with the assembled
// payload.  Server-side, the `pay_online` service flips payment_status
// to PAID, stamps paid_at and writes payment_trx_id + payment_gateway_ref.
//
// This is a SIMULATED gateway: nothing leaves the browser other than
// the POST to our own backend.  No real merchant credentials.
import { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';

import Modal from '@components/common/Modal';
import FormField from '@components/common/FormField';
import { useOrderStore } from '@context/useOrderStore';
import { formatPrice } from '@utils/formatters';

// Brand display metadata per gateway.  Kept local — no shared icon
// library — so the colors stay consistent with each brand's own
// marketing.  These do NOT need to match the real gateway; they're
// visual hints to the user about which flow they're in.
const METHOD_META = {
  BKASH: {
    label: 'bKash',
    short: 'bKash',
    accent: '#E2136E',
    accentClass: 'text-[#E2136E]',
    ringClass: 'focus-within:ring-[#E2136E]/30 focus-within:border-[#E2136E]/60',
    helper: "We'll redirect you to a bKash confirmation screen after submit.",
    icon: Smartphone,
    badge: 'Mobile wallet',
  },
  NAGAD: {
    label: 'Nagad',
    short: 'Nagad',
    accent: '#EE2A24',
    accentClass: 'text-[#EE2A24]',
    ringClass: 'focus-within:ring-[#EE2A24]/30 focus-within:border-[#EE2A24]/60',
    helper: 'Enter the Nagad-issued transaction id from the push notification.',
    icon: Smartphone,
    badge: 'Mobile wallet',
  },
  CARD: {
    label: 'Card',
    short: 'Card',
    accent: '#2563EB',
    accentClass: 'text-[#2563EB]',
    ringClass: 'focus-within:ring-[#2563EB]/30 focus-within:border-[#2563EB]/60',
    helper: 'We accept Visa, MasterCard and AmEx. 3-D Secure will run if your bank requires it.',
    icon: CreditCard,
    badge: 'Visa · MasterCard · AmEx',
  },
};

// Simple, browser-side validators so the modal can fail fast and keep
// the simulated experience snappy.  The backend revalidates.
function validateFields(method, fields) {
  const errors = {};
  if (method === 'BKASH' || method === 'NAGAD') {
    if (!/^01[3-9]\d{8}$/.test((fields.walletMobile || '').trim())) {
      errors.walletMobile = 'Enter a valid 11-digit BD mobile number (01XXXXXXXXX).';
    }
    if (!/^[A-Za-z0-9]{6,}$/.test((fields.trxId || '').trim())) {
      errors.trxId = 'Transaction id must be at least 6 alphanumeric characters.';
    }
  } else if (method === 'CARD') {
    const digits = (fields.cardNumber || '').replace(/\s+/g, '');
    if (!/^\d{13,19}$/.test(digits)) {
      errors.cardNumber = 'Card number must be 13–19 digits.';
    }
    if (!/^(0[1-9]|1[0-2])\/?\d{2}$/.test((fields.cardExpiry || '').trim())) {
      errors.cardExpiry = 'Expiry must be MM/YY.';
    }
    if (!/^\d{3,4}$/.test((fields.cardCvc || '').trim())) {
      errors.cardCvc = 'CVC must be 3 or 4 digits.';
    }
    if (!(fields.cardName || '').trim()) {
      errors.cardName = 'Cardholder name is required.';
    }
  }
  return errors;
}

// Pretty-print a card number with spaces every 4 digits so the input
// reads naturally as the user types.
function formatCardNumber(value) {
  return (value || '')
    .replace(/[^\d]/g, '')
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, '$1 ');
}

const PaymentMethodModal = ({
  open,
  onClose,
  onPaid,
  orderNumber,
  paymentMethod,
  amount,
}) => {
  const meta = METHOD_META[paymentMethod] || METHOD_META.BKASH;
  const payOnline = useOrderStore((s) => s.payOnline);

  // Per-method form state.  We don't try to share a single schema —
  // the shapes diverge too much to be worth the abstraction.
  const [walletMobile, setWalletMobile] = useState('');
  const [trxId, setTrxId] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [cardName, setCardName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [topError, setTopError] = useState('');

  // Reset form state every time we (re)open the modal — otherwise the
  // values from the previous attempt would linger.
  useEffect(() => {
    if (!open) return;
    setWalletMobile('');
    setTrxId('');
    setCardNumber('');
    setCardExpiry('');
    setCardCvc('');
    setCardName('');
    setSubmitting(false);
    setFieldErrors({});
    setTopError('');
  }, [open, paymentMethod]);

  const Icon = meta.icon;

  const submitDisabled = useMemo(() => submitting, [submitting]);

  const onSubmit = async (event) => {
    event.preventDefault();
    setTopError('');

    const fields = {
      walletMobile,
      trxId,
      cardNumber,
      cardExpiry,
      cardCvc,
      cardName,
    };
    const errors = validateFields(paymentMethod, fields);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    let payload;
    if (paymentMethod === 'BKASH' || paymentMethod === 'NAGAD') {
      payload = {
        trx_id: trxId.trim(),
        gateway_ref: walletMobile.trim(),
      };
    } else {
      // Card: synthesize a stable gateway_ref from last 4 + expiry.
      const last4 = cardNumber.replace(/\s+/g, '').slice(-4) || '0000';
      payload = {
        trx_id: `CARD-${last4}-${Date.now().toString(36).toUpperCase()}`,
        gateway_ref: `visa-ish·${last4}·${cardExpiry}`,
      };
    }

    setSubmitting(true);
    try {
      const updated = await payOnline(orderNumber, payload);
      onPaid?.(updated);
    } catch (err) {
      // Surface the DRF envelope if we have one, else fall back to err.message.
      const body = err?.response?.data;
      let friendly = '';
      if (body && typeof body === 'object') {
        // {field: [msgs]} → first message
        const first = Object.values(body).find(
          (v) => Array.isArray(v) && v.length > 0,
        );
        if (first) friendly = String(first[0]);
      }
      setTopError(friendly || err?.message || 'Payment failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Icon className={`h-4 w-4 ${meta.accentClass}`} />
          <span>Pay with {meta.label}</span>
        </span>
      }
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary hover:bg-surface-100 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="payment-method-form"
            disabled={submitDisabled}
            className="inline-flex items-center gap-2 rounded-md bg-accent-600 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-700 disabled:opacity-60"
            style={{ backgroundColor: meta.accent }}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
            {submitting
              ? 'Recording…'
              : `Pay ${amount || ''}`}
          </button>
        </>
      }
    >
      <form id="payment-method-form" onSubmit={onSubmit} className="space-y-4">
        {/* Summary banner — amount + method badge + secure hint */}
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border border-border bg-surface-50 px-4 py-3`}
        >
          <div>
            <p className="text-xs uppercase tracking-wide text-text-secondary">
              Order
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-text-primary">
              {orderNumber}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wide text-text-secondary">
              Amount due
            </p>
            <p className="mt-0.5 text-sm font-semibold text-text-primary">
              {amount || '—'}
            </p>
          </div>
        </div>

        <p className="flex items-start gap-2 text-[11px] text-text-secondary">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-emerald-600" />
          <span>
            This is a simulated gateway — no real charge will be made.
            You'll receive an instant confirmation in the order timeline.
          </span>
        </p>

        {paymentMethod === 'BKASH' || paymentMethod === 'NAGAD' ? (
          <div className="space-y-3">
            <FormField
              label="Your mobile number"
              hint="The bKash / Nagad-registered number you paid from."
              error={fieldErrors.walletMobile}
            >
              <div
                className={`flex items-center rounded-md border border-border bg-surface px-3 ${meta.ringClass}`}
              >
                <Smartphone className="mr-2 h-4 w-4 text-text-secondary" />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  value={walletMobile}
                  onChange={(e) =>
                    setWalletMobile(e.target.value.replace(/[^\d]/g, '').slice(0, 11))
                  }
                  placeholder="01XXXXXXXXX"
                  className="flex-1 bg-transparent py-2 text-sm text-text-primary outline-none placeholder:text-text-secondary"
                />
              </div>
            </FormField>

            <FormField
              label="Transaction id (TrxID)"
              hint="Shown in your bKash / Nagad confirmation SMS."
              error={fieldErrors.trxId}
            >
              <div
                className={`flex items-center rounded-md border border-border bg-surface px-3 ${meta.ringClass}`}
              >
                <Wallet className="mr-2 h-4 w-4 text-text-secondary" />
                <input
                  type="text"
                  value={trxId}
                  onChange={(e) =>
                    setTrxId(e.target.value.replace(/\s+/g, '').toUpperCase())
                  }
                  placeholder="8N7K3J2Q1M"
                  className="flex-1 bg-transparent py-2 text-sm font-mono text-text-primary outline-none placeholder:text-text-secondary"
                />
              </div>
            </FormField>

            <p className="text-[11px] text-text-secondary">{meta.helper}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <FormField
              label="Cardholder name"
              error={fieldErrors.cardName}
            >
              <input
                type="text"
                value={cardName}
                onChange={(e) => setCardName(e.target.value)}
                placeholder="As printed on the card"
                className={`w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none ${meta.ringClass}`}
              />
            </FormField>

            <FormField
              label="Card number"
              error={fieldErrors.cardNumber}
            >
              <div
                className={`flex items-center rounded-md border border-border bg-surface px-3 ${meta.ringClass}`}
              >
                <CreditCard className="mr-2 h-4 w-4 text-text-secondary" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                  placeholder="4242 4242 4242 4242"
                  className="flex-1 bg-transparent py-2 text-sm font-mono tracking-wider text-text-primary outline-none placeholder:text-text-secondary"
                />
              </div>
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField
                label="Expiry (MM/YY)"
                error={fieldErrors.cardExpiry}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={cardExpiry}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^\d]/g, '').slice(0, 4);
                    setCardExpiry(
                      digits.length > 2
                        ? `${digits.slice(0, 2)}/${digits.slice(2)}`
                        : digits,
                    );
                  }}
                  placeholder="08/29"
                  className={`w-full rounded-md border border-border bg-surface px-3 py-2 text-sm font-mono text-text-primary outline-none ${meta.ringClass}`}
                />
              </FormField>
              <FormField label="CVC" error={fieldErrors.cardCvc}>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={cardCvc}
                  onChange={(e) =>
                    setCardCvc(e.target.value.replace(/[^\d]/g, '').slice(0, 4))
                  }
                  placeholder="123"
                  className={`w-full rounded-md border border-border bg-surface px-3 py-2 text-sm font-mono text-text-primary outline-none ${meta.ringClass}`}
                />
              </FormField>
            </div>

            <p className="text-[11px] text-text-secondary">{meta.helper}</p>
          </div>
        )}

        {topError && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            {topError}
          </p>
        )}

        <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-text-secondary">
          <ShieldCheck className="h-3 w-3 text-emerald-600" />
          Encrypted · {meta.badge}
        </p>
      </form>
    </Modal>
  );
};

export default PaymentMethodModal;