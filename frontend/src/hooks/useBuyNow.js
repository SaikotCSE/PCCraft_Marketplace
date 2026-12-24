// useBuyNow — put a product in the cart and go straight to checkout.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useCartStore } from '@context/useCartStore';
import { paths } from '@routes/routePaths';
import { toastError } from '@utils/toastError';

export function useBuyNow({ product, quantity = 1 }) {
  const navigate = useNavigate();
  const [buying, setBuying] = useState(false);

  const buyNow = async () => {
    if (!product?.id || buying) return;
    setBuying(true);
    try {
      // Pressing it twice must not order twice as many.
      const { items, addItem } = useCartStore.getState();
      const inCart = items.find((item) => item.product.id === product.id)?.quantity ?? 0;
      if (inCart < quantity) await addItem(product, quantity - inCart);
      // Visitors are asked to sign in there, and keep their cart.
      navigate(paths.checkout());
    } catch (err) {
      toastError(err, 'Could not add this item to your cart. Please try again.');
    } finally {
      setBuying(false);
    }
  };

  return { buyNow, buying };
}

export default useBuyNow;
