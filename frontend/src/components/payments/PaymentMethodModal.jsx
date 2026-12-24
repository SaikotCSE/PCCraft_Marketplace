// PaymentMethodModal — pay for an order with bKash, Nagad or a card.
//
// There is no payment provider behind this yet: the form only records a
// payment on our own server (`POST /orders/<number>/pay/`). A card's number
// and CVC never leave the browser; only its last four digits are sent.
import { useEffect, useState } from 'react';
import { Info, Loader2 } from 'lucide-react';

import FormField from '@components/common/FormField';
import Modal from '@components/common/Modal';
import { orderService } from '@services/orderService';
import { formatPrice } from '@utils/formatters';
import { paymentMethod } from '@utils/paymentMethods';

const FORM_ID = 'payment-form';
const digits = (value) => value.replace(/\D/g, '');

const WALLET_FIELDS = [
  {
    name: 'mobile',
    label: 'Your mobile number',
    hint: 'The number you paid from.',
    placeholder: '01XXXXXXXXX',
    inputMode: 'numeric',
    format: (value) => digits(value).slice(0, 11),
    check: (value) =>
      /^01[3-9]\d{8}$/.test(value) ? '' : 'Enter an 11-digit mobile number (01XXXXXXXXX).',
  },
  {
    name: 'trxId',
    label: 'Transaction ID (TrxID)',
    hint: 'Shown in the confirmation SMS.',
    placeholder: '8N7K3J2Q1M',
    format: (value) => value.replace(/\s/g, '').toUpperCase().slice(0, 64),
    check: (value) =>
      /^[A-Z0-9]{6,}$/.test(value) ? '' : 'At least 6 letters and digits.',
  },
];

const CARD_FIELDS = [
  {
    name: 'cardName',
    label: 'Cardholder name',
    placeholder: 'As printed on the card',
    format: (value) => value,
    check: (value) => (value.trim() ? '' : 'Enter the name on the card.'),
  },
  {
    name: 'cardNumber',
    label: 'Card number',
    placeholder: '4242 4242 4242 4242',
    inputMode: 'numeric',
    format: (value) => digits(value).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 '),
    check: (value) =>
      /^\d{13,19}$/.test(digits(value)) ? '' : 'A card number has 13 to 19 digits.',
  },
  {
    name: 'cardExpiry',
    label: 'Expiry (MM/YY)',
    placeholder: '08/29',
    inputMode: 'numeric',
    format: (value) => digits(value).slice(0, 4).replace(/^(\d{2})(\d)/, '$1/$2'),
    check: (value) => {
      const [, month, year] = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(value) ?? [];
      if (!month) return 'Write the expiry as MM/YY.';
      // A card is good until the end of its month.
      return new Date(2000 + Number(year), Number(month), 1) > new Date()
        ? ''
        : 'This card has expired.';
    },
  },
  {
    name: 'cardCvc',
    label: 'CVC',
    placeholder: '123',
    inputMode: 'numeric',
    format: (value) => digits(value).slice(0, 4),
    check: (value) => (/^\d{3,4}$/.test(value) ? '' : 'The CVC has 3 or 4 digits.'),
  },
];

const payloadFor = (method, values) => {
  if (method !== 'CARD') return { trx_id: values.trxId, gateway_ref: values.mobile };
  const last4 = digits(values.cardNumber).slice(-4);
  return {
    trx_id: `CARD-${last4}-${Date.now().toString(36).toUpperCase()}`,
    gateway_ref: `card ending ${last4}`,
  };
};

/**
 * @param {object} props
 * @param {object} props.order
 * @param {(order: object) => void} props.onPaid  Gets the updated order.
 */
const PaymentMethodModal = ({ open, order, onClose, onPaid }) => {
  const [values, setValues] = useState({});
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValues({});
    setErrors({});
    setFailure('');
  }, [open]);

  const { label, Icon, accent } = paymentMethod(order);
  const fields = order.payment_method === 'CARD' ? CARD_FIELDS : WALLET_FIELDS;
  const amount = formatPrice(order.total);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const found = Object.fromEntries(
      fields.map(({ name, check }) => [name, check(values[name] ?? '')]),
    );
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    setSubmitting(true);
    setFailure('');
    try {
      onPaid(
        await orderService.payOnline(
          order.order_number,
          payloadFor(order.payment_method, values),
          { suppressToast: true },
        ),
      );
    } catch (err) {
      setFailure(err.response?.data?.error?.message || 'The payment failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? undefined : onClose}
      title={
        <span className="flex items-center gap-2">
          <Icon className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
          Pay with {label}
        </span>
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary hover:bg-surface-100 disabled:opacity-60"
          >
            Pay later
          </button>
          <button
            type="submit"
            form={FORM_ID}
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: accent }}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'Paying…' : `Pay ${amount}`}
          </button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Demo payment: no money moves. Please don&apos;t enter real card details.
        </p>

        <dl className="flex justify-between text-sm">
          <div>
            <dt className="text-xs text-text-secondary">Order</dt>
            <dd className="font-mono font-semibold text-text-primary">{order.order_number}</dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-text-secondary">Amount due</dt>
            <dd className="font-semibold text-text-primary">{amount}</dd>
          </div>
        </dl>

        {fields.map(({ name, label: fieldLabel, hint, format, placeholder, inputMode }) => (
          <FormField key={name} label={fieldLabel} hint={hint} error={errors[name]}>
            <input
              value={values[name] ?? ''}
              onChange={(e) => setValues({ ...values, [name]: format(e.target.value) })}
              placeholder={placeholder}
              inputMode={inputMode}
              autoComplete="off"
            />
          </FormField>
        ))}

        {failure && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {failure}
          </p>
        )}
      </form>
    </Modal>
  );
};

export default PaymentMethodModal;
