// ProductCard — single product tile used in ProductGrid (Shop, Category, Search).
//
// Per spec §2.7. Image + PriceDisplay + StockBadge + brand badge + title.
//
// Tier-1 UX additions (see docs/newegg-research-2026-07-01.md §7):
//   - Discount badge overlaid on the image (top-left, when > 0).
//   - Rating row above the price (★ + count, Newegg-style).
//   - "Save ৳X" savings line below the price.
//   - Reserved slot (PCBuilderChip) at the bottom — Tier 3 will populate it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCart, Heart, Star, Zap, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import PriceDisplay from './PriceDisplay';
import StockBadge from './StockBadge';
import { useWishlistStore } from '@context/useWishlistStore';
import { useCartStore } from '@context/useCartStore';
import { useBuyNow } from '@hooks/useBuyNow';

const PLACEHOLDER_IMG =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="%23e5e7eb"/></svg>';

const ProductCard = ({ product, onAddToCart, onToggleWishlist, pcBuilderSlot = null }) => {
  // Subscribe to the wishlist store so the heart flips + recolors as soon as
  // the user toggles. The store handles anonymous-vs-authenticated transparently
  // (local add for anon, server round-trip for logged-in users).
  const hasInWishlist = useWishlistStore((s) =>
    product?.id ? s.has(product.id) : false,
  );
  const toggleWishlist = useWishlistStore((s) => s.toggle);

  // Default add-to-cart handler — falls back to the global cart store so the
  // button works on every listing surface (Home, Shop, Category, Search,
  // cross-sell, etc.) without each parent having to wire `onAddToCart`.
  // A caller-supplied prop still wins so screens like the cart page can
  // override behaviour (e.g. open the mini-cart drawer).
  const cartAddItem = useCartStore((s) => s.addItem);
  const [adding, setAdding] = useState(false);

  // Reuses the same one-click buy-now flow as the PDP — see
  // `frontend/src/hooks/useBuyNow.js`. Cards default to qty=1.
  const { buyNow: handleBuyNow, buying } = useBuyNow({ product, quantity: 1 });

  if (!product) return null;

  const {
    slug,
    name,
    primary_image,
    primary_image_url,
    brand,
    category,
    base_price,
    discounted_price,
    effective_price,
    discount_percent = 0,
    stock_status,
    stock_quantity = 0,
    is_featured,
    avg_rating = 0,
    review_count = 0,
  } = product;

  const outOfStock =
    stock_status === 'OUT_OF_STOCK' || Number(stock_quantity) <= 0;

  const handleAddToCart = async (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (adding) return;
    if (onAddToCart) {
      onAddToCart(product);
      return;
    }
    if (!product?.id || outOfStock) return;
    setAdding(true);
    try {
      await cartAddItem({ product_id: product.id, quantity: 1 });
      toast.success(`${product.name} added to cart`);
    } catch (err) {
      toast.error(
        err?.response?.data?.error?.message ||
          'Could not add to cart. Please try again.',
      );
    } finally {
      setAdding(false);
    }
  };

  // ProductListSerializer/ProductInlineSerializer return `primary_image` as
  // a plain absolute URL string. Other call sites (cart, wishlist, orders)
  // use the same shape. Fall back to `primary_image_url` (cart/order items)
  // and finally to the inline grey placeholder so missing images don't break
  // the grid layout.
  const img = primary_image_url || primary_image || PLACEHOLDER_IMG;
  const imgAlt = (typeof primary_image === 'object' && primary_image?.alt_text) || name;
  // Savings = (list/struck price) − effective price. Use base_price as the
  // reference so it always reads non-negative when a discount is active.
  const savings =
    Number(discount_percent) > 0 && Number(base_price) > Number(effective_price)
      ? Math.round(Number(base_price) - Number(effective_price))
      : 0;
  const hasDiscount = Number(discount_percent) > 0;
  const hasRating = Number(review_count) > 0 && Number(avg_rating) > 0;

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition-shadow hover:shadow-lg">
      <Link to={`/products/${slug}`} className="block aspect-square overflow-hidden bg-bg-muted">
        <img
          src={img}
          alt={imgAlt}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </Link>

      {/* Badge cluster — top corners. Featured = top-left, Discount = top-left
          (Featured takes precedence visually by stacking above). */}
      <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
        {is_featured && (
          <span className="rounded-full bg-accent-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
            Featured
          </span>
        )}
        {hasDiscount && (
          <span
            className="inline-flex items-center justify-center rounded-full bg-danger px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm"
            aria-label={`${discount_percent} percent off`}
          >
            -{discount_percent}%
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          {brand?.slug ? (
            <Link
              to={`/products?brand=${brand.slug}`}
              className="truncate text-xs font-medium uppercase tracking-wide text-text-secondary hover:text-accent-500"
            >
              {brand.name}
            </Link>
          ) : (
            <span />
          )}
          <StockBadge stock_status={stock_status} stock_quantity={stock_quantity} />
        </div>

        <Link to={`/products/${slug}`} className="flex-1">
          <h3 className="line-clamp-2 text-sm font-semibold text-text-primary hover:text-accent-500">
            {name}
          </h3>
        </Link>

        {category?.name && (
          <span className="text-xs text-text-secondary">in {category.name}</span>
        )}

        {/* Rating row — sits directly above the price, Newegg-style. Links
            to the detail page's #reviews anchor when present. */}
        {hasRating && (
          <Link
            to={`/products/${slug}#reviews`}
            className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-accent-500"
            aria-label={`Rated ${Number(avg_rating).toFixed(1)} out of 5 from ${review_count} reviews`}
          >
            <Star className="h-3.5 w-3.5 fill-warning stroke-warning" />
            <span className="font-medium text-text-primary">
              {Number(avg_rating).toFixed(1)}
            </span>
            <span>({review_count.toLocaleString()})</span>
          </Link>
        )}

        <PriceDisplay
          base_price={base_price}
          discounted_price={discounted_price}
          effective_price={effective_price}
          discount_percent={discount_percent}
          size="md"
        />

        {/* Savings line — only renders when a discount is active. */}
        {savings > 0 && (
          <p className="text-xs font-medium text-danger">
            Save ৳{savings.toLocaleString()}
          </p>
        )}

        {/* Reserved slot for the future PCBuilderChip (Tier 3). Renders
            nothing today; the parent grid can pass pcBuilderSlot={slot}
            and once we ship the chip it'll appear here without breaking
            any caller that doesn't pass the prop. */}
        {pcBuilderSlot && (
          <div data-pcbuilder-slot={pcBuilderSlot} className="mt-1" />
        )}

        <div className="mt-auto flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={adding || outOfStock}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {adding ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShoppingCart className="h-4 w-4" />
            )}
            {adding ? 'Adding…' : 'Add to cart'}
          </button>
          {/* Buy-now shortcut: lands on the same one-click order flow the
              PDP exposes. Hidden when out of stock so the disabled Add to
              cart is the only CTA. */}
          {!outOfStock && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                handleBuyNow();
              }}
              disabled={buying}
              aria-label="Buy now with cash on delivery"
              title="Buy now"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-accent-500 bg-surface px-2.5 py-2 text-xs font-semibold text-accent-600 transition-colors hover:bg-accent-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {buying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              <span>{buying ? 'Placing…' : 'Buy now'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={async (e) => {
              e.preventDefault();
              // Honour a caller-supplied handler first so a future parent
              // (e.g. WishlistPage) can override behaviour, but default to
              // the store toggle which is the canonical path for Shop /
              // Category / Search / Home grids.
              if (onToggleWishlist) {
                onToggleWishlist(product);
                return;
              }
              if (!product?.id) return;
              // Optimistic UI: flip the heart colour immediately so a
              // double-click doesn't sit on the "loading" frame. The store
              // handles network idempotency for us.
              const willAdd = !hasInWishlist;
              try {
                await toggleWishlist(product.id);
                toast.success(
                  willAdd
                    ? `${product.name} added to wishlist`
                    : `${product.name} removed from wishlist`,
                );
              } catch (err) {
                // axiosInstance's response interceptor already surfaces the
                // backend envelope message; only toast a fallback if the
                // error is network-only / non-envelope.
                if (!err?.response?.data?.error?.message) {
                  toast.error('Could not update your wishlist. Please try again.');
                }
              }
            }}
            aria-label={hasInWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
            aria-pressed={hasInWishlist}
            className={
              hasInWishlist
                ? 'rounded-lg border border-danger bg-danger/10 p-2 text-danger transition-colors hover:bg-danger/15'
                : 'rounded-lg border border-border p-2 text-text-secondary transition-colors hover:border-danger hover:text-danger'
            }
          >
            <Heart
              className={`h-4 w-4 ${hasInWishlist ? 'fill-danger' : ''}`}
            />
          </button>
        </div>
      </div>
    </article>
  );
};

export default ProductCard;