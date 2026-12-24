// useAddPartsToCart — "Add all to cart" for the parts of a build.
import { useState } from 'react';
import toast from 'react-hot-toast';

import { useCartStore } from '@context/useCartStore';
import { toastError } from '@utils/toastError';

export function useAddPartsToCart() {
  const [adding, setAdding] = useState(false);

  /** @param {object[]} products  Product cards; one that fills two slots comes twice. */
  const addParts = async (products) => {
    setAdding(true);
    try {
      const failed = await useCartStore.getState().addAll(products);
      const added = products.length - failed.length;
      if (added > 0) toast.success(`${added} part${added === 1 ? '' : 's'} added to your cart`);
      if (failed.length > 0) {
        toast.error(`Not available: ${failed.map((product) => product.name).join(', ')}`);
      }
    } catch (err) {
      toastError(err, 'Could not add the parts to your cart.');
    } finally {
      setAdding(false);
    }
  };

  return { addParts, adding };
}

export default useAddPartsToCart;
