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
//      service can read it back. addItem merges by product_id.
//   3. Resolve an address. Prefer useOrderStore.defaultAddressId; if
//      empty (cart-only user never loaded their address book), fetch
//      and pick the default. If still no address, redirect to /checkout
//      where the address picker + creation form lives.
//   4. POST /api/v1/orders/ via useOrderStore.placeOrder with
//      payment_method=COD (the only wired method today).
//   5. On success: toast + navigate to /orders/<order_number>/.
//   6. On failure: surface API error detail via toast.
//
// Returns { buyNow, buying }. The caller wires `onClick={buyNow}` and
// disables the button while `buying` is true.
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';

import { useAuthStore } from '@context/useAuthStore';
import { useOrderStore } from '@context/useOrderStore';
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
 *                                       redirect target (e.g. PDPs may
 *                                       pass `paths.cart()` after a
 *                                       "buy now" instead).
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
  const placeOrder = useOrderStore((s) => s.placeOrder);
  const defaultAddressId = useOrderStore((s) => s.defaultAddressId);
  const fetchAddresses = useOrderStore((s) => s.fetchAddresses);

  const [buying, setBuying] = useState(false);

  const buyNow = useCallback(async () => {
    if (!product?.id || buying) return;
    const inStock =
      product.stock_status !== 'OUT_OF_STOCK' &&
      (product.stock_quantity ?? 1) > 0;
    if (!inStock) return;

    // Auth gate — buy-now is a server-side order, so unauthenticated users
    // get punted to /login with a `next` back to this surface.
    if (!isAuthenticated) {
      toast.error('Please sign in to place an order.');
      const next = loginNext ?? `${window.location.pathname}${window.location.search}`;
      navigate(`${paths.login()}?next=${encodeURIComponent(next)}`, {
        replace: false,
      });
      return;
    }

    setBuying(true);
    try {
      // Seed the cart server-side so the order service can read it back.
      // addItem merges by product_id, so existing cart lines aren't duped.
      await addToCart({ product_id: product.id, quantity });

      // Resolve an address. Prefer the cached defaultAddressId; fall back
      // to a one-shot fetchAddresses() if the user signed in via a flow
      // that didn't load the address book.
      let addressId = defaultAddressId;
      if (!addressId) {
        try {
          const list = await fetchAddresses();
          addressId = list?.find((a) => a.is_default)?.id || null;
        } catch {
          // fall through to checkout with a clearer message
        }
      }
      if (!addressId) {
        toast.error('Add a shipping address to place an order.');
        navigate(paths.checkout(), { replace: false });
        return;
      }

      const order = await placeOrder({
        address_id: addressId,
        payment_method: 'COD',
        notes: '',
      });
      const orderNumber = order?.order_number;
      if (!orderNumber) {
        throw new Error('Order created but no order_number returned.');
      }
      toast.success(`Order ${orderNumber} placed — pay on delivery.`);
      const target = successPath || paths.orderDetail(orderNumber);
      navigate(target, { replace: false });
    } catch (err) {
      const detail = err?.response?.data;
      const friendly =
        (detail && (detail.detail || detail.error || detail.message)) ||
        err?.message ||
        'Could not place your order. Please try again.';
      toast.error(friendly);
    } finally {
      setBuying(false);
    }
  }, [
    addToCart,
    buying,
    defaultAddressId,
    fetchAddresses,
    isAuthenticated,
    loginNext,
    navigate,
    placeOrder,
    product,
    quantity,
    successPath,
  ]);

  return { buyNow, buying };
}

export default useBuyNow;