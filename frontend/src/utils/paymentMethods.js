// paymentMethods — how each payment method looks across the app.
import { CreditCard, Smartphone, Truck } from 'lucide-react';

/** Keyed by the API's `payment_method`. */
export const PAYMENT_METHODS = Object.freeze({
  COD: {
    label: 'Cash on Delivery',
    description: 'Pay in cash when your order arrives at your door.',
    Icon: Truck,
    accent: '#0EA5E9',
  },
  BKASH: {
    label: 'bKash',
    description: 'Pay with your bKash mobile wallet.',
    Icon: Smartphone,
    accent: '#E2136E',
  },
  NAGAD: {
    label: 'Nagad',
    description: 'Pay with your Nagad mobile wallet.',
    Icon: Smartphone,
    accent: '#EE2A24',
  },
  CARD: {
    label: 'Credit / Debit Card',
    description: 'Visa, Mastercard and other major cards.',
    Icon: CreditCard,
    accent: '#2563EB',
  },
});

export const paymentMethod = (order) =>
  PAYMENT_METHODS[order?.payment_method] ?? PAYMENT_METHODS.COD;
