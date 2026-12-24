// WishlistCard — single product tile inside the wishlist grid.
//
// Shows product image, brand, name, price, stock state, and two
// actions: "Move to cart" and "Remove from wishlist". The Move-to-cart
// action calls the dedicated backend endpoint so the wishlist row and
// the cart line stay in sync server-side (we just refresh both stores
// locally afterwards).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, ShoppingCart, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';

import { useWishlistStore } from '@context/useWishlistStore';
import { toastError } from '@utils/toastError';
import { paths } from '@routes/routePaths';
import PriceDisplay from '@components/products/PriceDisplay';
import ProductImage from '@components/products/ProductImage';

const WishlistCard = ({ item }) => {
  const { product } = item;
  const { slug, name } = product;
  const brand = product.brand?.name;
  const available = !item.is_unavailable && Number(product.stock_quantity) > 0;

  const [busy, setBusy] = useState(false);
  const remove = useWishlistStore((s) => s.remove);

  const run = async (action, done, failed) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (err) {
      toastError(err, failed);
      setBusy(false); // on success the card is gone
    }
  };

  const onMove = () =>
    run(
      () => useWishlistStore.getState().moveToCart(item),
      `Moved "${name}" to your cart.`,
      'Could not move the item to your cart.',
    );
  const onRemove = () =>
    run(
      () => remove(item.id),
      `Removed "${name}" from your wishlist.`,
      'Could not remove the item from your wishlist.',
    );

  return (
    <article
      className="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition-shadow hover:shadow-lg"
      data-testid={`wishlist-item-${product.id}`}
    >
      <Link
        to={paths.productDetail(slug)}
        className="block aspect-square overflow-hidden bg-surface-100"
      >
        <ProductImage
          src={product.primary_image}
          alt={name}
          category={product.category}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </Link>

      <button
        type="button"
        onClick={onRemove}
        disabled={busy}
        aria-label="Remove from wishlist"
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-surface/90 text-danger-700 shadow-sm transition hover:bg-surface disabled:opacity-50"
      >
        <Heart className="h-4 w-4 fill-current" />
      </button>

      <div className="flex flex-1 flex-col gap-2 p-4">
        {brand && (
          <span className="truncate text-xs font-medium text-text-secondary">{brand}</span>
        )}
        <Link to={paths.productDetail(slug)} className="flex-1">
          <h2 className="line-clamp-2 text-sm font-semibold text-text-primary hover:text-accent-500">
            {name}
          </h2>
        </Link>

        <PriceDisplay
          base_price={product.base_price}
          discounted_price={product.discounted_price}
          effective_price={product.effective_price}
          discount_percent={product.discount_percent}
          size="md"
        />

        {!available && (
          <p className="rounded-md bg-warning/10 px-2 py-1 text-xs font-medium text-warning-700">
            Not available right now.
          </p>
        )}

        <div className="mt-auto flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={onMove}
            disabled={busy || !available}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ShoppingCart className="h-4 w-4" />
            Move to cart
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            aria-label="Remove from wishlist"
            className="rounded-lg border border-border p-2 text-text-secondary transition-colors hover:border-danger hover:text-danger-700 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

      </div>
    </article>
  );
};

export default WishlistCard;