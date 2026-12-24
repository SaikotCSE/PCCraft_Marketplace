// CheckoutPage — turn the cart into an order.
//
//   1. Delivery — choose or add an address, leave a note
//   2. Payment  — choose how to pay and place the order
//   3. Placed   — the order number
//
// Cash on delivery ends at step 3. For online payments the buyer goes on to
// the order's page, where the payment dialog opens (`?pay=1`).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  MapPin,
  PackageCheck,
  Pencil,
  Plus,
  Undo2,
} from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import Stepper from '@components/common/Stepper';
import AddressBlock from '@components/orders/AddressBlock';
import AddressFormModal from '@components/orders/AddressFormModal';
import { useCartStore } from '@context/useCartStore';
import { useAddresses } from '@hooks/useAddresses';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { orderService } from '@services/orderService';
import { cn } from '@utils/cn';
import { cartLineTotal, formatPrice } from '@utils/formatters';
import { PAYMENT_METHODS } from '@utils/paymentMethods';
import ProductImage from '@components/products/ProductImage';

const STEPS = [
  { title: 'Delivery', subtitle: 'Where to' },
  { title: 'Payment', subtitle: 'How to pay' },
  { title: 'Order placed', subtitle: 'All done' },
];
const DELIVERY = 0;
const PAYMENT = 1;
const PLACED = 2;

const CheckoutPage = () => {
  usePageTitle('Checkout · PCCraft');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const items = useCartStore((s) => s.items);
  const totals = useCartStore((s) => s.totals);
  const fetchCart = useCartStore((s) => s.fetch);
  const [cartState, setCartState] = useState('loading'); // 'loading' | 'ready' | 'failed'

  const book = useAddresses();
  const [step, setStep] = useState(DELIVERY);
  const [placedOrder, setPlacedOrder] = useState(null); // paid on delivery: nothing left to do
  const [chosenId, setChosenId] = useState(null);
  const [method, setMethod] = useState('COD');
  const [notes, setNotes] = useState('');
  const [editing, setEditing] = useState(null); // null | { address: object|null }

  // The first address is the default one. A chosen one can be deleted elsewhere.
  const address = book.addresses.find((a) => a.id === chosenId) ?? book.addresses[0];

  const loadCart = () => {
    setCartState('loading');
    fetchCart().then(
      () => setCartState('ready'),
      () => setCartState('failed'),
    );
  };
  // Prices and stock may have changed since the cart was loaded.
  useEffect(loadCart, [fetchCart]);

  const placeOrder = useMutation({
    mutationFn: () =>
      orderService.placeOrder(
        { address_id: address.id, notes: notes.trim(), payment_method: method },
        { suppressToast: true },
      ),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      if (method === 'COD') {
        setPlacedOrder(order);
      } else {
        navigate(`${paths.orderDetail(order.order_number)}?pay=1`, { replace: true });
      }
    },
    // Placing the order empties the cart; a refusal says what changed in it.
    onSettled: () => fetchCart().catch(() => {}),
  });

  if (placedOrder) {
    return (
      <Shell step={PLACED}>
        <Confirmation order={placedOrder} />
      </Shell>
    );
  }
  if (cartState !== 'ready' || placeOrder.isSuccess) {
    return (
      <Shell step={step}>
        {cartState === 'failed' ? (
          <ErrorState title="Could not load your cart" onRetry={loadCart} />
        ) : (
          <Skeleton className="h-64 w-full" rounded="rounded-xl" />
        )}
      </Shell>
    );
  }
  if (items.length === 0) {
    return (
      <Shell step={step}>
        <EmptyState
          title="Your cart is empty"
          description="Add a few products before heading to checkout."
          actionLabel="Browse products"
          onAction={() => navigate(paths.products())}
        />
      </Shell>
    );
  }

  const isBlocked = items.some((item) => item.is_unavailable);

  return (
    <Shell step={step}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {isBlocked && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Something in your cart is no longer available.{' '}
                <Link to={paths.cart()} className="font-semibold underline">
                  Remove it from your cart
                </Link>{' '}
                to continue.
              </span>
            </p>
          )}

          {step === DELIVERY ? (
            <>
              <AddressPicker
                book={book}
                selected={address}
                onSelect={setChosenId}
                onEdit={(target) => setEditing({ address: target })}
              />
              <label className="block text-sm font-medium text-text-primary">
                Note for the vendor (optional)
                <textarea
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
                />
              </label>
            </>
          ) : (
            <PaymentPicker selected={method} onSelect={setMethod} total={totals.total} />
          )}

          {placeOrder.isError && (
            <p
              role="alert"
              className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {placeOrder.error.response?.data?.error?.message ||
                'Could not place the order. Please try again.'}
            </p>
          )}

          <div className="flex items-center justify-between gap-3">
            {step === DELIVERY ? (
              <Link to={paths.cart()} className={SECONDARY}>
                <ArrowLeft className="h-4 w-4" />
                Back to cart
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setStep(DELIVERY)}
                disabled={placeOrder.isPending}
                className={SECONDARY}
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
            )}
            {step === DELIVERY ? (
              <button
                type="button"
                onClick={() => setStep(PAYMENT)}
                disabled={!address || isBlocked}
                className={PRIMARY}
              >
                Continue to payment
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => placeOrder.mutate()}
                disabled={!address || isBlocked || placeOrder.isPending}
                className={PRIMARY}
              >
                {placeOrder.isPending ? 'Placing order…' : 'Place order'}
              </button>
            )}
          </div>
        </div>

        <OrderSummary items={items} totals={totals} />
      </div>

      <AddressFormModal
        open={Boolean(editing)}
        address={editing?.address ?? null}
        save={book.save}
        onClose={() => setEditing(null)}
        onSaved={(saved) => setChosenId(saved.id)}
      />
    </Shell>
  );
};

const PRIMARY =
  'inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-4 py-2.5 text-sm font-medium text-text-primary shadow-sm hover:border-accent-500 disabled:opacity-50';

const Shell = ({ step, children }) => (
  <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
    <h1 className="font-heading text-3xl font-bold text-text-primary">Checkout</h1>
    <div className="my-6 rounded-xl border border-border bg-surface p-5 shadow-sm">
      {/* The last step is an outcome: show it as done, not as in progress. */}
      <Stepper steps={STEPS} currentStep={step === PLACED ? STEPS.length + 1 : step + 1} />
    </div>
    {children}
  </section>
);

// ─── Step 1 ──────────────────────────────────────────────────────────
const AddressPicker = ({ book, selected, onSelect, onEdit }) => (
  <fieldset className="min-w-0">
    <legend className="font-heading text-lg font-semibold text-text-primary">
      Where should we deliver?
    </legend>
    {book.isPending ? (
      <Skeleton className="mt-4 h-32 w-full" rounded="rounded-xl" />
    ) : book.isError ? (
      <ErrorState
        className="mt-4"
        title="Could not load your addresses"
        onRetry={book.refetch}
      />
    ) : book.addresses.length === 0 ? (
      <EmptyState
        className="mt-4"
        icon={MapPin}
        title="No saved addresses"
        description="Add a delivery address to continue."
        actionLabel="Add address"
        onAction={() => onEdit(null)}
      />
    ) : (
      <>
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {book.addresses.map((address) => {
            const isSelected = address.id === selected?.id;
            return (
              <li
                key={address.id}
                className={cn(
                  'relative rounded-xl border bg-surface shadow-sm transition',
                  isSelected
                    ? 'border-accent-500 ring-2 ring-accent-500/30'
                    : 'border-border hover:border-accent-300',
                )}
              >
                <label className="block cursor-pointer p-4">
                  <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    <input
                      type="radio"
                      name="address"
                      checked={isSelected}
                      onChange={() => onSelect(address.id)}
                      className="h-4 w-4 text-accent-500 focus:ring-accent-500"
                    />
                    {address.label}
                    {address.is_default && (
                      <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] text-accent-700">
                        Default
                      </span>
                    )}
                  </span>
                  <AddressBlock address={address} className="mt-2" />
                </label>
                <button
                  type="button"
                  onClick={() => onEdit(address)}
                  aria-label={`Edit address ${address.label}`}
                  className="absolute right-2 top-2 rounded p-2 text-text-secondary hover:text-accent-600"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
          <button
            type="button"
            onClick={() => onEdit(null)}
            className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border bg-surface px-4 py-2 font-medium text-text-primary hover:border-accent-500 hover:text-accent-600"
          >
            <Plus className="h-4 w-4" />
            Add new address
          </button>
          <Link
            to={`${paths.profile()}?tab=addresses`}
            className="font-medium text-accent-600 hover:underline"
          >
            Manage addresses
          </Link>
        </div>
      </>
    )}
  </fieldset>
);

// ─── Step 2 ──────────────────────────────────────────────────────────
const PaymentPicker = ({ selected, onSelect, total }) => (
  <fieldset className="min-w-0">
    <legend className="font-heading text-lg font-semibold text-text-primary">
      How would you like to pay?
    </legend>
    <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {Object.entries(PAYMENT_METHODS).map(([id, { label, description, Icon, accent }]) => {
        const isSelected = selected === id;
        return (
          <li key={id}>
            <label
              style={isSelected ? { borderColor: accent, boxShadow: `0 0 0 2px ${accent}33` } : undefined}
              className="flex h-full cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
            >
              <input
                type="radio"
                name="payment"
                checked={isSelected}
                onChange={() => onSelect(id)}
                className="mt-1 h-4 w-4"
                style={{ accentColor: accent }}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                  <Icon className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
                  {label}
                </span>
                <span className="mt-0.5 block text-xs text-text-secondary">{description}</span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
    <p className="mt-4 rounded-lg border border-border bg-surface-50 p-3 text-sm text-text-secondary">
      {selected === 'COD' ? (
        <>
          Have <strong className="text-text-primary">{formatPrice(total)}</strong> ready when your
          order arrives.
        </>
      ) : (
        <>
          After placing the order you pay{' '}
          <strong className="text-text-primary">{formatPrice(total)}</strong> with{' '}
          {PAYMENT_METHODS[selected].label}. We prepare it once it&apos;s paid.
        </>
      )}
    </p>
  </fieldset>
);

// ─── Step 3 ──────────────────────────────────────────────────────────
const Confirmation = ({ order }) => (
  <div className="rounded-xl border border-border bg-surface p-8 text-center shadow-sm">
    <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-emerald-100 text-emerald-700">
      <PackageCheck className="h-10 w-10" aria-hidden="true" />
    </div>
    <h2 className="mt-5 font-heading text-2xl font-bold text-text-primary">Order placed!</h2>
    <p className="mt-2 text-sm text-text-secondary">
      Thanks for shopping with PCCraft. Follow its progress on the order&apos;s page.
    </p>
    <p className="mt-6 text-xs font-medium uppercase tracking-wide text-text-secondary">
      Order number
    </p>
    <p className="font-mono text-lg font-bold text-text-primary">{order.order_number}</p>
    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
      <Link to={paths.orderDetail(order.order_number)} className={PRIMARY}>
        <Check className="h-4 w-4" />
        View order
      </Link>
      <Link to={paths.products()} className={SECONDARY}>
        Continue shopping
      </Link>
    </div>
  </div>
);

// ─── Sidebar ─────────────────────────────────────────────────────────
const OrderSummary = ({ items, totals }) => (
  <aside className="lg:sticky lg:top-20 lg:self-start">
    <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
      <h2 className="font-heading text-base font-semibold text-text-primary">Order summary</h2>
      <ul
        tabIndex={0}
        aria-label="Items in this order"
        className="mt-3 max-h-80 space-y-3 overflow-y-auto"
      >
        {items.map((item) => (
          <li
            key={item.id}
            className={cn('flex items-center gap-2 text-xs', item.is_unavailable && 'opacity-50')}
          >
            <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-md border border-border bg-surface-50">
              <ProductImage src={item.product.primary_image} category={item.product.category} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-text-primary">{item.product.name}</p>
              <p className="text-text-secondary">
                {item.is_unavailable
                  ? 'Not available'
                  : `${item.quantity} × ${formatPrice(item.product.effective_price)}`}
              </p>
            </div>
            {!item.is_unavailable && (
              <span className="font-semibold text-text-primary">
                {formatPrice(cartLineTotal(item))}
              </span>
            )}
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-1.5 border-t border-border pt-3 text-sm">
        {[
          ['Subtotal', totals.subtotal],
          ['Shipping', totals.shipping],
          ['VAT (5%)', totals.tax],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between text-text-secondary">
            <dt>{label}</dt>
            <dd className="font-medium text-text-primary">{formatPrice(value)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-border pt-2 text-base">
          <dt className="font-semibold text-text-primary">Total</dt>
          <dd className="font-bold text-text-primary">{formatPrice(totals.total)}</dd>
        </div>
      </dl>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-text-secondary">
        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
        Returns within 7 days of delivery
      </p>
    </div>
  </aside>
);

export default CheckoutPage;
