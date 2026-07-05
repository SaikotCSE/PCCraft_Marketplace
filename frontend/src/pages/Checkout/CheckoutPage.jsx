// CheckoutPage — Module 4 customer checkout (the final missing piece).
//
// Per spec §"MODULE 4 — Frontend Tasks":
//   * Step 1 — Shipping Address
//       - Saved address cards; default one highlighted with accent-500
//         border.
//       - "Add New Address" opens a Modal with the address form.
//       - Per-card Edit / Delete (delete disabled on default).
//   * Step 2 — Order Review
//       - Cart items (vendor name, qty, unit price, line total).
//       - Subtotal, shipping (Free / ৳0 placeholder), tax (৳0 placeholder),
//         Total. "Back" returns to Step 1.
//   * Step 3 — Payment
//       - "Cash on Delivery" card pre-selected.
//       - bKash, Nagad, Card cards present but disabled with
//         "Coming Soon" badge.
//   * Step 4 — Confirmation
//       - Framer Motion checkmark animation.
//       - Order number displayed prominently.
//       - "View Order" button → /orders/{order_number}.
//       - Cart is cleared once we reach this step.
//
// All API calls go through orderService + cartService (per CLAUDE.md
// rule #6). Address mutations use the Zustand store so the address
// book stays in sync with the rest of the app.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CreditCard,
  Edit3,
  MapPin,
  PackageCheck,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { useCartStore } from '@context/useCartStore';
import { useOrderStore } from '@context/useOrderStore';
import { usePageTitle } from '@hooks/usePageTitle';
import EmptyState from '@components/common/EmptyState';
import Modal from '@components/common/Modal';
import Skeleton from '@components/common/Skeleton';
import Stepper from '@components/common/Stepper';
import { cn } from '@/utils/cn';
import { formatPrice, cartSubtotal, cartLineTotal } from '@utils/formatters';
import { paths } from '@routes/routePaths';

// 3 canonical steps — labels per the redesigned ordering workflow.
//
// Per the redesigned ordering workflow the customer journey is:
//
//   1. Shipping + Review   — pick delivery address AND confirm items
//                            on the same page, then tap "Pay now" to
//                            continue. The "Pay now" CTA only advances
//                            to step 2; the actual charge happens once
//                            the customer picks a method.
//   2. Payment method      — pick Cash on Delivery, bKash, Nagad, or
//                            Credit / Debit Card and tap "Place order".
//                            Online methods redirect straight to the
//                            matching gateway via `?pay=`; COD shows
//                            the in-page confirmation.
//   3. Order placed        — order number + "View order" / "Continue
//                            shopping". Vendor fulfilment
//                            (Confirm → Process → Ship → Deliver)
//                            never lives on the checkout flow itself;
//                            it shows up on the OrderDetailPage
//                            timeline once the vendor moves the
//                            order forward.
const STEPS = [
  { title: 'Shipping & Review', subtitle: 'Where + what' },
  { title: 'Payment', subtitle: 'How to pay' },
  { title: 'Order placed', subtitle: 'Vendor takes over' },
];

// Shipping, tax, and the running total are owned by the cart store
// (useCartStore.computeTotals) so the Cart page and Checkout agree on
// the same number — checkout used to hard-code 0/0/Free here, which
// drifted from what the store actually charges. Read them from the
// store below instead.

// Empty form factory — keeps the modal pristine on each open.
const emptyAddressForm = () => ({
  label: 'Home',
  full_name: '',
  phone: '',
  street_address: '',
  address_line2: '',
  city: '',
  district: '',
  postal_code: '',
  country: 'Bangladesh',
  is_default: false,
});

const CheckoutPage = () => {
  usePageTitle('Checkout · PCCraft');
  const navigate = useNavigate();

  // ---- stores ----
  const cartItems = useCartStore((s) => s.items);
  const cartTotals = useCartStore((s) => s.totals);
  const fetchCart = useCartStore((s) => s.fetch);
  const clearCart = useCartStore((s) => s.clear);
  const cartLoading = useCartStore((s) => s.isLoading);

  const addresses = useOrderStore((s) => s.addresses);
  const defaultAddressId = useOrderStore((s) => s.defaultAddressId);
  const addressesLoading = useOrderStore((s) => s.addressesLoading);
  const fetchAddresses = useOrderStore((s) => s.fetchAddresses);
  const createAddress = useOrderStore((s) => s.createAddress);
  const updateAddress = useOrderStore((s) => s.updateAddress);
  const deleteAddress = useOrderStore((s) => s.deleteAddress);
  const setDefaultAddress = useOrderStore((s) => s.setDefaultAddress);
  const placeOrder = useOrderStore((s) => s.placeOrder);
  const ordersError = useOrderStore((s) => s.ordersError);

  // ---- local UI state ----
  const [step, setStep] = useState(0);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('COD');
  const [modal, setModal] = useState(null); // null | { mode: 'add' | 'edit', address? }
  const [placing, setPlacing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState(null);

  // ---- data load ----
  useEffect(() => {
    fetchCart().catch(() => {});
    fetchAddresses().catch(() => {});
  }, [fetchCart, fetchAddresses]);

  // Default the selected address once addresses load.
  useEffect(() => {
    if (!selectedAddressId && addresses.length > 0) {
      setSelectedAddressId(defaultAddressId || addresses[0].id);
    }
  }, [addresses, defaultAddressId, selectedAddressId]);

  // ---- derived ----
  const subtotal = useMemo(() => cartSubtotal(cartItems), [cartItems]);
  // shipping / tax / total come from the cart store so the cart page and
  // checkout stay in lockstep (cart store charges ৳60 shipping + 5% VAT).
  const shipping = Number(cartTotals?.shipping ?? 0);
  const tax = Number(cartTotals?.tax ?? 0);
  const total = Number(cartTotals?.total ?? subtotal + shipping + tax);
  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || null,
    [addresses, selectedAddressId],
  );
  const cartIsEmpty = !cartLoading && cartItems.length === 0;

  // If we placed the order and there's nothing left in the cart, the
  // server has cleared it for us. Don't bounce the user — keep them on
  // the confirmation step.

  // ---- handlers ----
  const goNext = () => setStep((s) => Math.min(STEPS.length - 1, s + 1));
  const goBack = () => setStep((s) => Math.max(0, s - 1));

  const onPlaceOrder = async () => {
    if (!selectedAddressId) {
      toast.error('Please choose a shipping address.');
      setStep(0);
      return;
    }
    setPlacing(true);
    try {
      const order = await placeOrder({
        address_id: selectedAddressId,
        notes: '',
        payment_method: paymentMethod,
      });
      // Eagerly clear the local cart so step 3 looks correct even
      // before the next fetch resolves.
      try {
        await clearCart();
      } catch {
        /* server already cleared it; safe to ignore */
      }
      setPlacedOrder(order);

      // For online methods, skip the in-page "Order placed" card and
      // bounce straight to the order detail page with `?pay=` so the
      // PaymentMethodModal auto-opens and the buyer pays immediately.
      if (paymentMethod !== 'COD' && order?.order_number) {
        const url = `${paths.orderDetail(order.order_number)}?pay=${encodeURIComponent(paymentMethod)}`;
        navigate(url, { replace: true });
        return;
      }

      setStep(2);
      toast.success('Order placed successfully!');
    } catch (err) {
      // The store now stores a friendly, field-level message on
      // `ordersError`; mirror it into a toast and rely on the inline
      // banner above the button for the long-form copy. We still log
      // the raw error so devs can inspect the Axios envelope.
      const msg =
        useOrderStore.getState().ordersError ||
        err?.response?.data?.detail ||
        err?.message ||
        'Failed to place order';
      toast.error(msg);
      // eslint-disable-next-line no-console
      console.error('Place order failed', err);
    } finally {
      setPlacing(false);
    }
  };

  // ── render ─────────────────────────────────────────────────────
  // Empty-cart guard: if a user lands on /checkout without any items,
  // send them back to the cart screen.
  if (cartIsEmpty && !placedOrder) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <EmptyState
          icon={Truck}
          title="Your cart is empty"
          description="Add a few products before heading to checkout."
          actionLabel="Browse products"
          onAction={() => navigate(paths.products())}
        />
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6">
        <button
          type="button"
          onClick={() => navigate(paths.cart())}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to cart
        </button>
        <h1 className="mt-2 font-heading text-3xl font-bold text-text-primary">
          Checkout
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Complete your order in three quick steps.
        </p>
      </header>

      {/* Stepper */}
      <div className="mb-8 rounded-xl border border-border bg-surface p-5 shadow-sm">
        <Stepper steps={STEPS} currentStep={step + 1} />
      </div>

      {/* Step body */}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          {/* Step 1 — Shipping + Review combined on a single screen. */}
          {step === 0 && (
            <div className="space-y-6">
              <header>
                <h2 className="font-heading text-lg font-semibold text-text-primary">
                  Shipping address &amp; review
                </h2>
                <p className="mt-1 text-sm text-text-secondary">
                  Pick where to deliver and confirm what's in the box. Then tap{' '}
                  <span className="font-semibold text-text-primary">Pay now</span> to choose
                  your payment method.
                </p>
              </header>

              <StepAddress
                addresses={addresses}
                loading={addressesLoading}
                selectedAddressId={selectedAddressId}
                onSelect={setSelectedAddressId}
                onAdd={() => setModal({ mode: 'add' })}
                onEdit={(a) => setModal({ mode: 'edit', address: a })}
                onDelete={(a) => {
                  if (a.is_default) {
                    toast.error('Cannot delete the default address.');
                    return;
                  }
                  if (window.confirm(`Delete address "${a.label || a.full_name}"?`)) {
                    deleteAddress(a.id).catch(() => {});
                  }
                }}
                onSetDefault={(a) => setDefaultAddress(a.id).catch(() => {})}
              />
              {/* Line-item review intentionally lives in the right-side
                  Order summary sidebar only — duplicating it under the
                  shipping address used to make the page feel twice as long. */}
            </div>
          )}

          {/* Step 2 — Payment method picker. */}
          {step === 1 && (
            <StepPayment
              selected={paymentMethod}
              onSelect={setPaymentMethod}
              total={total}
            />
          )}

          {/* Step 3 — Order placed confirmation. */}
          {step === 2 && (
            <StepConfirmation order={placedOrder} />
          )}

          {/* Nav row */}
          <div className="mt-6 flex items-center justify-between">
            <button
              type="button"
              onClick={goBack}
              disabled={step === 0 || step === 2 || placing}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary shadow-sm hover:border-accent-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>

            {/* Step 1 → "Pay now" advances to the payment-method step. */}
            {step === 0 && (
              <button
                type="button"
                onClick={goNext}
                disabled={!selectedAddressId || cartItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Pay now
                <ArrowRight className="h-4 w-4" />
              </button>
            )}

            {/* Step 2 → "Place order" submits the order. */}
            {step === 1 && (
              <div className="flex flex-col items-end gap-2">
                {ordersError && (
                  <div
                    role="alert"
                    className="w-full max-w-md rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700"
                  >
                    <p className="font-semibold">Could not place order</p>
                    <p className="mt-0.5 break-words">{ordersError}</p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={onPlaceOrder}
                  disabled={placing || !selectedAddressId}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {placing
                    ? 'Placing order…'
                    : `Place order · ${
                        PAYMENT_METHODS.find((m) => m.id === paymentMethod)?.label || 'Cash on Delivery'
                      }`}
                  {!placing && <Check className="h-4 w-4" />}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Order summary sidebar */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <h3 className="font-heading text-base font-semibold text-text-primary">
              Order summary
            </h3>
            <ul className="mt-3 space-y-2 text-sm">
              {cartItems.slice(0, 4).map((it) => {
                const product = it.product || {};
                const productName =
                  it.product_name || product.name || it.name || 'Item';
                const productImage =
                  it.primary_image_url ||
                  product.primary_image ||
                  product.primary_image_url ||
                  product.images?.[0]?.image ||
                  '';
                const qty = Number(it.quantity ?? 1);
                const unitPrice =
                  it.unit_price != null
                    ? Number(it.unit_price)
                    : Number(
                        it.price ??
                          product.effective_price ??
                          product.discounted_price ??
                          product.base_price ??
                          0,
                      );
                const line = cartLineTotal(it);
                return (
                  <li
                    key={it.id ?? it.product_id}
                    className="flex items-center gap-2"
                  >
                    <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-md border border-border bg-surface-50">
                      {productImage ? (
                        <img
                          src={productImage}
                          alt={productName}
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="truncate font-medium text-text-primary">
                        {productName}
                      </p>
                      <p className="text-text-secondary">
                        {qty} × {formatPrice(unitPrice)}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-text-primary">
                      {formatPrice(line)}
                    </span>
                  </li>
                );
              })}
              {cartItems.length > 4 && (
                <li className="text-[11px] text-text-secondary">
                  +{cartItems.length - 4} more item(s)
                </li>
              )}
            </ul>

            <dl className="mt-4 space-y-1.5 border-t border-border pt-3 text-sm">
              <SummaryRow label="Subtotal" value={formatPrice(subtotal)} />
              <SummaryRow
                label="Shipping"
                value={shipping === 0 ? 'Free' : formatPrice(shipping)}
              />
              <SummaryRow label="VAT" value={formatPrice(tax)} />
              <div className="mt-2 flex justify-between border-t border-border pt-2 text-base">
                <dt className="font-semibold text-text-primary">Total</dt>
                <dd className="font-bold text-text-primary">{formatPrice(total)}</dd>
              </div>
            </dl>

            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-text-secondary">
              <ShieldCheck className="h-3.5 w-3.5" />
              Your order is protected by PCCraft Buyer Guarantee.
            </div>
          </div>
        </aside>
      </div>

      {/* Address modal */}
      {modal && (
        <AddressModal
          open
          mode={modal.mode}
          address={modal.address}
          hasExisting={addresses.length > 0}
          onClose={() => setModal(null)}
          onSubmit={async (values) => {
            try {
              if (modal.mode === 'add') {
                await createAddress(values);
                toast.success('Address added.');
              } else {
                await updateAddress(modal.address.id, values);
                toast.success('Address updated.');
              }
              setModal(null);
            } catch {
              /* toast handled by interceptor */
            }
          }}
        />
      )}
    </section>
  );
};

// ─────────────────────────────────────────────────────────────────────
// Step 1 — Shipping address
// ─────────────────────────────────────────────────────────────────────
const StepAddress = ({
  addresses,
  loading,
  selectedAddressId,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onSetDefault,
}) => {
  if (loading && addresses.length === 0) {
    return (
      <div className="space-y-3">
        {[...Array(2)].map((_, i) => (
          <Skeleton key={i} className="h-28 w-full" rounded="rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <div>
      <h2 className="font-heading text-lg font-semibold text-text-primary">
        Shipping address
      </h2>
      <p className="mt-1 text-sm text-text-secondary">
        Pick where you'd like your order delivered.
      </p>

      {addresses.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={MapPin}
            title="No saved addresses"
            description="Add a delivery address to continue."
            actionLabel="Add address"
            onAction={onAdd}
          />
        </div>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {addresses.map((a) => {
            const isSelected = a.id === selectedAddressId;
            return (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onSelect(a.id)}
                  className={cn(
                    'group relative flex w-full flex-col items-start gap-1 rounded-xl border bg-surface p-4 text-left shadow-sm transition',
                    isSelected
                      ? 'border-accent-500 ring-2 ring-accent-500/30'
                      : 'border-border hover:border-accent-300',
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      <MapPin className="h-3.5 w-3.5" />
                      {a.label || 'Address'}
                    </span>
                    {a.is_default && (
                      <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-700">
                        Default
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-text-primary">
                    {a.full_name}
                  </p>
                  <p className="text-xs text-text-secondary">{a.phone}</p>
                  <p className="mt-1 text-xs text-text-secondary">
                    {a.street_address}
                    {a.address_line2 ? `, ${a.address_line2}` : ''}
                    <br />
                    {a.city}
                    {a.district ? `, ${a.district}` : ''} {a.postal_code}
                  </p>

                  {/* Actions */}
                  <span
                    role="presentation"
                    onClick={(e) => e.stopPropagation()}
                    className="mt-3 flex items-center gap-3 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onEdit(a)}
                      className="inline-flex items-center gap-1 font-medium text-text-secondary hover:text-accent-600"
                    >
                      <Edit3 className="h-3 w-3" /> Edit
                    </button>
                    {!a.is_default && (
                      <button
                        type="button"
                        onClick={() => onDelete(a)}
                        className="inline-flex items-center gap-1 font-medium text-text-secondary hover:text-danger"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    )}
                    {!a.is_default && (
                      <button
                        type="button"
                        onClick={() => onSetDefault(a)}
                        className="font-medium text-text-secondary hover:text-accent-600"
                      >
                        Set default
                      </button>
                    )}
                  </span>

                  {isSelected && (
                    <span className="absolute right-3 top-3 inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent-500 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {addresses.length > 0 && (
        <button
          type="button"
          onClick={onAdd}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-dashed border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary shadow-sm hover:border-accent-500 hover:text-accent-600"
        >
          <Plus className="h-4 w-4" />
          Add new address
        </button>
      )}

      <p className="mt-3 text-xs text-text-secondary">
        Need to manage your address book?{' '}
        <Link
          to={`${paths.profile()}?tab=addresses`}
          className="inline-flex items-center gap-1 font-medium text-accent-600 hover:text-accent-700 hover:underline"
        >
          Manage addresses in profile
          <ArrowRight className="h-3 w-3" />
        </Link>
      </p>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────
// Step 2 — Review items
// ─────────────────────────────────────────────────────────────────────
// `hideHeading` lets the parent render a unified outer heading when
// review sits alongside another card on the same step (avoids two
// competing h2s on screen).
const StepReview = ({ cartItems, hideHeading = false }) => (
  <div>
    {!hideHeading && (
      <>
        <h2 className="font-heading text-lg font-semibold text-text-primary">
          Review your order
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          Confirm the items and quantities before payment.
        </p>
      </>
    )}

    <ul className={`divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-sm ${hideHeading ? '' : 'mt-4'}`}>
      {cartItems.map((it) => {
        const qty = Number(it.quantity ?? 0);
        const unitPrice =
          it.unit_price != null
            ? Number(it.unit_price)
            : Number(
                it.price ??
                  it.product?.effective_price ??
                  it.product?.discounted_price ??
                  it.product?.base_price ??
                  0,
              );
        const line = cartLineTotal(it);
        const name = it.product_name || it.name || 'Product';
        const image = it.primary_image_url || it.image_url;
        const vendor =
          it.vendor_name ||
          it.vendor?.store_name ||
          (it.product?.vendor?.store_name ?? '');
        return (
          <li key={it.id ?? it.product_id} className="flex items-start gap-4 p-4">
            <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-md border border-border bg-surface-50">
              {image ? (
                <img src={image} alt={name} className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-medium text-text-primary">{name}</p>
              {vendor && (
                <p className="mt-0.5 text-xs text-text-secondary">Sold by {vendor}</p>
              )}
              <p className="mt-1 text-xs text-text-secondary">
                {formatPrice(unitPrice)} × {qty}
              </p>
            </div>
            <span className="text-sm font-semibold text-text-primary">{formatPrice(line)}</span>
          </li>
        );
      })}
    </ul>

    {/* Price placeholder block — mirrors the sidebar but rendered inline for mobile. */}
    <div className="mt-4 rounded-xl border border-border bg-surface p-4 text-sm shadow-sm sm:hidden">
      <PriceBlock />
    </div>
  </div>
);

const PriceBlock = () => {
  const cartItems = useCartStore((s) => s.items);
  const cartTotals = useCartStore((s) => s.totals);
  const subtotal = cartSubtotal(cartItems);
  const shipping = Number(cartTotals?.shipping ?? 0);
  const tax = Number(cartTotals?.tax ?? 0);
  const total = Number(cartTotals?.total ?? subtotal + shipping + tax);
  return (
    <dl className="space-y-1.5">
      <SummaryRow label="Subtotal" value={formatPrice(subtotal)} />
      <SummaryRow
        label="Shipping"
        value={shipping === 0 ? 'Free' : formatPrice(shipping)}
      />
      <SummaryRow label="VAT" value={formatPrice(tax)} />
      <div className="mt-2 flex justify-between border-t border-border pt-2 text-base">
        <dt className="font-semibold text-text-primary">Total</dt>
        <dd className="font-bold text-text-primary">
          {formatPrice(total)}
        </dd>
      </div>
    </dl>
  );
};

// ─────────────────────────────────────────────────────────────────────
// Step 3 — Payment
// ─────────────────────────────────────────────────────────────────────
const PAYMENT_METHODS = [
  {
    id: 'COD',
    label: 'Cash on Delivery',
    description: 'Pay in cash when your order arrives at your door.',
    helper: 'Pay on delivery',
    icon: Wallet,
    accent: '#0EA5E9',
    accentClass: 'bg-sky-50 text-sky-700',
  },
  {
    id: 'BKASH',
    label: 'bKash',
    description: 'Pay securely with your bKash mobile wallet.',
    helper: 'Pay now',
    icon: Smartphone,
    accent: '#E2136E',
    accentClass: 'bg-pink-50 text-pink-700',
  },
  {
    id: 'NAGAD',
    label: 'Nagad',
    description: 'Pay with your Nagad mobile wallet.',
    helper: 'Pay now',
    icon: Smartphone,
    accent: '#EE2A24',
    accentClass: 'bg-red-50 text-red-700',
  },
  {
    id: 'CARD',
    label: 'Credit / Debit Card',
    description: 'Visa, Mastercard and other major cards.',
    helper: 'Pay now',
    icon: CreditCard,
    accent: '#2563EB',
    accentClass: 'bg-blue-50 text-blue-700',
  },
];

const StepPayment = ({ selected, onSelect, total }) => {
  return (
    <div>
      <h2 className="font-heading text-lg font-semibold text-text-primary">
        Choose a payment method
      </h2>
      <p className="mt-1 text-sm text-text-secondary">
        Pick <span className="font-medium text-text-primary">Cash on Delivery</span>, a mobile
        banking option (<span className="font-medium text-text-primary">bKash</span> /{' '}
        <span className="font-medium text-text-primary">Nagad</span>), or a credit / debit card.{' '}
        {selected === 'COD'
          ? 'You will hand over the cash to the delivery agent once your order arrives.'
          : `You'll be redirected to the secure ${PAYMENT_METHODS.find((m) => m.id === selected)?.label || ''} page after placing the order.`}
      </p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {PAYMENT_METHODS.map((m) => {
          const Icon = m.icon;
          const isSelected = selected === m.id;
          return (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onSelect(m.id)}
                style={
                  isSelected
                    ? { borderColor: m.accent, boxShadow: `0 0 0 2px ${m.accent}33` }
                    : undefined
                }
                className={cn(
                  'relative flex w-full items-start gap-3 rounded-xl border bg-surface p-4 text-left shadow-sm transition',
                  isSelected ? '' : 'border-border hover:opacity-90',
                )}
              >
                <span
                  className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full"
                  style={{
                    backgroundColor: `${m.accent}1A`,
                    color: m.accent,
                  }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-text-primary">
                      {m.label}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                      style={{
                        backgroundColor: `${m.accent}1A`,
                        color: m.accent,
                      }}
                    >
                      {m.helper}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {m.description}
                  </span>
                </span>
                {isSelected && (
                  <span
                    className="absolute right-3 top-3 inline-flex h-5 w-5 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: m.accent }}
                  >
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {/* Selected-method summary strip */}
      <div className="mt-4 rounded-lg border border-border bg-surface-50 p-3 text-xs text-text-secondary">
        {selected === 'COD' ? (
          <>
            You'll pay <span className="font-semibold text-text-primary">{formatPrice(total || 0)}</span> in cash when the
            delivery agent hands over your order. The vendor will mark the order as paid after
            collecting the cash.
          </>
        ) : (
          <>
            You'll be redirected to the{' '}
            <span className="font-semibold text-text-primary">
              {PAYMENT_METHODS.find((m) => m.id === selected)?.label || ''}
            </span>{' '}
            secure checkout for{' '}
            <span className="font-semibold text-text-primary">{formatPrice(total || 0)}</span>{' '}
            after placing the order.
          </>
        )}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────
// Step 4 — Confirmation
// ─────────────────────────────────────────────────────────────────────
const StepConfirmation = ({ order }) => {
  const navigate = useNavigate();
  return (
    <div className="rounded-xl border border-border bg-surface p-8 text-center shadow-sm">
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 18 }}
        className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-emerald-100 text-emerald-600"
      >
        <PackageCheck className="h-10 w-10" />
      </motion.div>

      <motion.h2
        initial={{ y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.15 }}
        className="mt-5 font-heading text-2xl font-bold text-text-primary"
      >
        Order placed!
      </motion.h2>
      <motion.p
        initial={{ y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.25 }}
        className="mt-2 text-sm text-text-secondary"
      >
        Thanks for shopping with PCCraft. The vendor has been notified and will now confirm,
        pack, and ship your order.
      </motion.p>

      <motion.div
        initial={{ y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.35 }}
        className="mx-auto mt-6 inline-flex flex-col items-center gap-1 rounded-lg border border-border bg-surface-50 px-5 py-3"
      >
        <span className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
          Order number
        </span>
        <span className="font-mono text-lg font-bold text-text-primary">
          {order?.order_number || '—'}
        </span>
      </motion.div>

      <motion.div
        initial={{ y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.45 }}
        className="mt-6 flex flex-wrap items-center justify-center gap-3"
      >
        <button
          type="button"
          onClick={() => navigate(paths.orderDetail(order?.order_number || ''))}
          disabled={!order?.order_number}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-400 disabled:opacity-60"
        >
          View order
          <ArrowRight className="h-4 w-4" />
        </button>
        <Link
          to={paths.products()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary hover:border-accent-500"
        >
          Continue shopping
        </Link>
      </motion.div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────
// Address modal — add / edit
// ─────────────────────────────────────────────────────────────────────
const AddressModal = ({
  open,
  mode,
  address,
  hasExisting,
  onClose,
  onSubmit,
}) => {
  const [values, setValues] = useState(emptyAddressForm());
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  // Reset whenever the modal opens or switches mode.
  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && address) {
      setValues({
        label: address.label || 'Home',
        full_name: address.full_name || '',
        phone: address.phone || '',
        street_address: address.street_address || '',
        address_line2: address.address_line2 || '',
        city: address.city || '',
        district: address.district || '',
        postal_code: address.postal_code || '',
        country: address.country || 'Bangladesh',
        is_default: !!address.is_default,
      });
    } else {
      setValues({
        ...emptyAddressForm(),
        // First address auto-defaults server-side; surface that in UI too.
        is_default: !hasExisting,
      });
    }
    setErrors({});
  }, [open, mode, address, hasExisting]);

  const setField = (name) => (e) => {
    const v = e?.target?.type === 'checkbox' ? e.target.checked : e.target.value;
    setValues((prev) => ({ ...prev, [name]: v }));
  };

  const validate = () => {
    const next = {};
    if (!values.full_name.trim()) next.full_name = 'Full name is required.';
    if (!values.phone.trim()) next.phone = 'Phone is required.';
    if (values.phone.trim().length < 7) next.phone = 'Phone looks too short.';
    if (!values.street_address.trim())
      next.street_address = 'Street address is required.';
    if (!values.city.trim()) next.city = 'City is required.';
    if (!values.district.trim()) next.district = 'District is required.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setSubmitting(true);
    try {
      await onSubmit({
        ...values,
        // Trim all string fields for cleanliness.
        full_name: values.full_name.trim(),
        phone: values.phone.trim(),
        street_address: values.street_address.trim(),
        address_line2: values.address_line2.trim(),
        city: values.city.trim(),
        district: values.district.trim(),
        postal_code: values.postal_code.trim(),
      });
    } catch {
      // parent handles the toast
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'edit' ? 'Edit address' : 'Add new address'}
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-text-primary hover:border-accent-500 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={submitting}
            className="rounded-md bg-accent-500 px-4 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-accent-400 disabled:opacity-60"
          >
            {submitting ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Save address'}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="grid gap-3 sm:grid-cols-2"
      >
        <Field label="Label" className="sm:col-span-1">
          <select
            value={values.label}
            onChange={setField('label')}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          >
            <option value="Home">Home</option>
            <option value="Office">Office</option>
            <option value="Other">Other</option>
          </select>
        </Field>

        <Field label="Full name" error={errors.full_name} required>
          <input
            type="text"
            value={values.full_name}
            onChange={setField('full_name')}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="Phone" error={errors.phone} required>
          <input
            type="tel"
            value={values.phone}
            onChange={setField('phone')}
            placeholder="+880 1XXX XXX XXX"
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="Street address" error={errors.street_address} required className="sm:col-span-2">
          <input
            type="text"
            value={values.street_address}
            onChange={setField('street_address')}
            placeholder="House + road"
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="Address line 2 (optional)" className="sm:col-span-2">
          <input
            type="text"
            value={values.address_line2}
            onChange={setField('address_line2')}
            placeholder="Apartment, floor, etc."
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="City" error={errors.city} required>
          <input
            type="text"
            value={values.city}
            onChange={setField('city')}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="District" error={errors.district} required>
          <input
            type="text"
            value={values.district}
            onChange={setField('district')}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="Postal code">
          <input
            type="text"
            value={values.postal_code}
            onChange={setField('postal_code')}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <Field label="Country">
          <input
            type="text"
            value={values.country}
            onChange={setField('country')}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-sm focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
          />
        </Field>

        <label className="sm:col-span-2 mt-1 inline-flex items-center gap-2 text-sm text-text-primary">
          <input
            type="checkbox"
            checked={values.is_default}
            onChange={setField('is_default')}
            className="h-4 w-4 rounded border-border text-accent-500 focus:ring-accent-500"
          />
          Set as default address
        </label>
      </form>
    </Modal>
  );
};

// ─────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────
const SummaryRow = ({ label, value, valueClass = '' }) => (
  <div className="flex items-center justify-between text-text-secondary">
    <dt>{label}</dt>
    <dd className={cn('font-medium', valueClass || 'text-text-primary')}>
      {value}
    </dd>
  </div>
);

const Field = ({ label, error, required, children, className = '' }) => (
  <div className={className}>
    <label className="mb-1 block text-xs font-medium text-text-secondary">
      {label}
      {required && <span className="ml-0.5 text-danger">*</span>}
    </label>
    {children}
    {error && <p className="mt-1 text-[11px] text-danger">{error}</p>}
  </div>
);

export default CheckoutPage;
