// useBuyNow — shared one-click "Buy now" handler.
//
// Used by:
//   - ProductDetailPage (full-width CTA next to "Add to cart")
//   - ProductCard (compact icon-only button on listing/grid cards)
//
// Flow:
//   1. Auth gate: unauthenticated users are bounced to /login with a
//      `next=<current path>` query so they come back to the same surface.
//   2. Seed the cart server-side via useCartStore.addItem so the order
//      service can read it back. addItem merges by product_id, so
//      existing cart lines aren't duped.
//   3. Navigate to /checkout, where the user picks a shipping address,
//      picks a payment method, and confirms. (The Checkout page owns
//      the actual `placeOrder` call — see `CheckoutPage.jsx`.)
//
// Returning to the checkout surface (instead of submitting the order
// directly) keeps the three-step funnel — Shipping → Payment → Confirmation
// — consistent regardless of whether the user came from the PDP, a card,
// or PC Builder.
//
// Returns { buyNow, buying }. The caller wires `onClick={buyNow}` and
// disables the button while `buying` is true.
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';

import { useAuthStore } from '@context/useAuthStore';
import { useCartStore } from '@context/useCartStore';
import { paths } from '@/routes/routePaths';

/**
 * @param {object} options
 * @param {object} options.product   The product (must have `id`, `name`,
 *                                   and ideally `stock_quantity`).
 * @param {number} [options.quantity=1]  Quantity to order (defaults to 1
 *                                       so listing-card CTAs order a
 *                                       single unit).
 * @param {string} [options.successPath] Optional override for the
 *                                       post-checkout redirect target.
 *                                       Today the hook always lands on
 *                                       /checkout, so this is reserved
 *                                       for future flows (e.g. a cart
 *                                       mini-flow that skips checkout).
 * @param {string} [options.loginNext]   Optional override for the
 *                                       `next=` redirect target after
 *                                       sign-in. Defaults to the
 *                                       current location.pathname.
 */
export function useBuyNow({
  product,
  quantity = 1,
  successPath,
  loginNext,
} = {}) {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const addToCart = useCartStore((s) => s.addItem);

  // Suppress unused-arg lint while keeping `successPath` in the public
  // signature for future flows.
  void successPath;

  const [buying, setBuying] = useState(false);

  const buyNow = useCallback(async () => {
    if (!product?.id || buying) return;
    const inStock =
      product.stock_status !== 'OUT_OF_STOCK' &&
      (product.stock_quantity ?? 1) > 0;
    if (!inStock) return;

    // Auth gate — placing an order requires a session, so unauthenticated
    // users get punted to /login with a `next` back to this surface.
    if (!isAuthenticated) {
      toast.error('Please sign in to continue.');
      const next = loginNext ?? `${window.location.pathname}${window.location.search}`;
      navigate(`${paths.login()}?next=${encodeURIComponent(next)}`, {
        replace: false,
      });
      return;
    }

    setBuying(true);
    try {
      // Seed the cart server-side so /checkout's order summary shows the
      // line item (and the existing cart isn't duplicated — addItem
      // merges by product_id).
      await addToCart({ product_id: product.id, quantity });

      // Hand off to the Checkout page, which walks the user through
      // address → payment → confirmation.
      navigate(paths.checkout(), { replace: false });
    } catch (err) {
      const detail = err?.response?.data;
      // Pull a *string* out of whatever the backend returned. `detail.error`
      // is the API envelope — `{code, message, status}`, an object — so
      // passing it straight into `toast.error(...)` would render
      // `[object Object]` (and in dev, trigger the "Objects are not valid
      // as a React child (found: object with keys {code, message})" crash).
      const friendly =
        (typeof detail?.message === 'string' && detail.message) ||
        (typeof detail?.error?.message === 'string' && detail.error.message) ||
        (typeof detail?.detail === 'string' && detail.detail) ||
        (typeof detail?.error === 'string' && detail.error) ||
        (typeof err?.message === 'string' && err.message) ||
        'Could not add this item to your cart. Please try again.';
      toast.error(friendly);
    } finally {
      setBuying(false);
    }
  }, [
    addToCart,
    buying,
    isAuthenticated,
    loginNext,
    navigate,
    product,
    quantity,
  ]);

  return { buyNow, buying };
}

export default useBuyNow;