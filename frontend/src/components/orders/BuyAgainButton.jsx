// BuyAgainButton — puts everything from an earlier order in the cart, at
// today's prices.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';

import { useCartStore } from '@context/useCartStore';
import { paths } from '@routes/routePaths';
import { toastError } from '@utils/toastError';

const BuyAgainButton = ({ items }) => {
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);

  const buyAgain = async () => {
    setAdding(true);
    try {
      const products = items.map((item) => ({
        id: item.product_id,
        name: item.product_name_snapshot,
        quantity: item.quantity,
      }));
      const failed = await useCartStore
        .getState()
        .addAll(products, (product) => product.quantity);
      if (failed.length > 0) {
        const names = failed.map((product) => product.name).join(', ');
        toast.error(`Sold out, or not enough left: ${names}`);
      }
      if (failed.length < products.length) navigate(paths.cart());
    } catch (err) {
      toastError(err, 'Could not add the products to your cart.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <button
      type="button"
      onClick={buyAgain}
      disabled={adding}
      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-text-primary hover:border-accent-500 hover:text-accent-600 disabled:opacity-60"
    >
      {adding ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
      )}
      Buy again
    </button>
  );
};

export default BuyAgainButton;
