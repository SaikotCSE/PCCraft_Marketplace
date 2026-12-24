// CartSummary — totals + checkout CTA + clear-cart button.
//
// Two layouts:
//   - `compact`              — used inside CartDrawer: only the totals and the
//                             way to checkout, so the items keep their room.
//   - `!compact` (default)   — used inside CartPage. Sticky right column.
//
// VAT and shipping are estimates; the server prices the order.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Trash2, Lock } from 'lucide-react';

import { useCartStore } from '@context/useCartStore';
import { useAuthStore } from '@context/useAuthStore';
import ConfirmDialog from '@components/common/ConfirmDialog';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { toastError } from '@utils/toastError';
import { paths } from '@routes/routePaths';
import toast from 'react-hot-toast';

const CartSummary = ({ compact = false }) => {
  const totals = useCartStore((s) => s.totals);
  const items = useCartStore((s) => s.items);
  const clear = useCartStore((s) => s.clear);
  const isLoading = useCartStore((s) => s.isLoading);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [confirming, setConfirming] = useState(false);

  const itemCount = items.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
  const blocked = itemCount === 0 || items.some((i) => i.is_unavailable);
  const hasUnavailable = items.some((i) => i.is_unavailable);
  const subtotal = Number(totals.subtotal ?? 0);
  const tax = Number(totals.tax ?? 0);
  const shipping = Number(totals.shipping ?? 0);
  const total = Number(totals.total ?? subtotal + tax + shipping);

  const onClear = async () => {
    setConfirming(false);
    try {
      await clear();
      toast.success('Cart cleared.');
    } catch (err) {
      toastError(err, 'Could not clear the cart.');
    }
  };

  return (
    <aside
      aria-label="Order summary"
      className={cn(
        'flex flex-col',
        compact
          ? 'gap-3'
          : 'gap-4 rounded-xl border border-border bg-surface p-4 shadow-sm lg:sticky lg:top-20 lg:p-6',
      )}
    >
      {!compact && (
        <div>
          <h2 className="font-heading text-lg font-semibold text-text-primary">Order summary</h2>
          <p className="mt-1 text-xs text-text-secondary">
            {itemCount} item{itemCount === 1 ? '' : 's'}
          </p>
        </div>
      )}

      <dl className={cn('text-sm', compact ? 'space-y-1' : 'space-y-2')}>
        <div className="flex justify-between text-text-secondary">
          <dt>Subtotal</dt>
          <dd className="font-medium text-text-primary">{formatPrice(subtotal)}</dd>
        </div>
        <div className="flex justify-between text-text-secondary">
          <dt>VAT (5%)</dt>
          <dd className="font-medium text-text-primary">{formatPrice(tax)}</dd>
        </div>
        <div className="flex justify-between text-text-secondary">
          <dt>Shipping</dt>
          <dd className="font-medium text-text-primary">{formatPrice(shipping)}</dd>
        </div>
        <div className="mt-2 flex justify-between border-t border-border pt-3 text-base">
          <dt className="font-semibold text-text-primary">Total</dt>
          <dd className="font-bold text-text-primary">{formatPrice(total)}</dd>
        </div>
      </dl>

      {hasUnavailable && (
        <p className="rounded-md bg-warning/10 px-3 py-2 text-xs text-warning-700">
          One or more items can’t be ordered as they are. Change or remove them first.
        </p>
      )}

      <Link
        to={paths.checkout()}
        aria-disabled={blocked}
        tabIndex={blocked ? -1 : undefined}
        className={`flex items-center justify-center gap-2 rounded-md bg-accent-500 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600 ${
          blocked ? 'pointer-events-none opacity-60' : ''
        }`}
      >
        {!isAuthenticated ? <Lock className="h-4 w-4" /> : <ShoppingBag className="h-4 w-4" />}
        {isAuthenticated ? 'Proceed to checkout' : 'Sign in to check out'}
      </Link>

      {!compact && (
        <>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={isLoading || itemCount === 0}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-surface-50 px-3 py-2 text-xs font-medium text-text-secondary hover:border-danger hover:text-danger-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear cart
          </button>
          <ConfirmDialog
            open={confirming}
            onClose={() => setConfirming(false)}
            onConfirm={onClear}
            title="Clear your cart?"
            description="This removes every item from your cart."
            confirmLabel="Clear cart"
            tone="danger"
          />
        </>
      )}
    </aside>
  );
};

export default CartSummary;
