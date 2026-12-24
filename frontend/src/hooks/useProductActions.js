// useProductActions — cart, wishlist and "buy now" for one product, with the
// messages that go with them.
import { useState } from 'react';
import toast from 'react-hot-toast';

import { useCartStore } from '@context/useCartStore';
import { useWishlistStore } from '@context/useWishlistStore';
import { useBuyNow } from '@hooks/useBuyNow';
import { toastError } from '@utils/toastError';

/** `product` may be missing while its page loads. */
export function useProductActions(product, quantity = 1) {
  const isSaved = useWishlistStore((s) => Boolean(product) && s.has(product.id));
  const toggle = useWishlistStore((s) => s.toggle);
  const addItem = useCartStore((s) => s.addItem);
  const [adding, setAdding] = useState(false);
  const { buyNow, buying } = useBuyNow({ product, quantity });

  const addToCart = async () => {
    setAdding(true);
    try {
      await addItem(product, quantity);
      toast.success(`${product.name}${quantity > 1 ? ` × ${quantity}` : ''} added to cart`);
    } catch (err) {
      toastError(err, 'Could not add to cart. Please try again.');
    } finally {
      setAdding(false);
    }
  };

  const toggleWishlist = async () => {
    try {
      const nowSaved = await toggle(product);
      toast.success(`${product.name} ${nowSaved ? 'added to' : 'removed from'} wishlist`);
    } catch (err) {
      toastError(err, 'Could not update your wishlist. Please try again.');
    }
  };

  return { isSaved, adding, buying, addToCart, buyNow, toggleWishlist };
}

export default useProductActions;
