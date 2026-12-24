// ProductBits — the small parts that a product's card, its row in a list and
// the comparison have in common.
import { Link } from 'react-router-dom';
import {
  Check,
  Heart,
  Loader2,
  Scale,
  ShoppingCart,
  Star,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { useCompareStore } from '@context/useCompareStore';
import { cn } from '@utils/cn';
import { STOCK_STATUS } from '@utils/constants';

/** Brand and category, one line. */
export const Origin = ({ product: { brand, category } }) => (
  <p className="truncate text-xs text-text-secondary">
    {brand?.slug && (
      <Link
        to={`/products?brand=${brand.slug}`}
        className="font-semibold uppercase tracking-wide hover:text-accent-600"
      >
        {brand.name}
      </Link>
    )}
    {brand?.slug && category?.name && ' · '}
    {category?.name}
  </p>
);

/** The rating leads to the reviews. Says nothing when there are none. */
export const Rating = ({ product: { slug, average_rating, review_count } }) => {
  if (!review_count) return null;
  const rating = Number(average_rating).toFixed(1);
  return (
    <Link
      to={`/products/${slug}#reviews`}
      className="inline-flex items-center gap-1 text-text-secondary hover:text-accent-600"
      aria-label={`Rated ${rating} out of 5, ${review_count} review${review_count === 1 ? '' : 's'}`}
    >
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
      <span className="font-medium text-text-primary">{rating}</span>
      <span>({review_count.toLocaleString()})</span>
    </Link>
  );
};

/** Only says something when it changes what the shopper can do. */
export const StockNote = ({ product: { stock_status, stock_quantity } }) => {
  if (stock_status === STOCK_STATUS.OUT_OF_STOCK)
    return <span className="font-semibold text-danger-700">Out of stock</span>;
  if (stock_status === STOCK_STATUS.LOW_STOCK)
    return <span className="font-semibold text-warning-700">Only {stock_quantity} left</span>;
  return null;
};

const FIT = {
  IN_BUILD: { icon: Wrench, label: 'In your build', className: 'bg-accent-50 text-accent-700' },
  OK: { icon: Check, label: 'Fits your build', className: 'bg-success-100 text-success-700' },
  WARNING: { icon: TriangleAlert, label: 'Check the fit', className: 'bg-amber-100 text-warning-700' },
  ERROR: { icon: X, label: 'Doesn’t fit', className: 'bg-danger-100 text-danger-700' },
};

/** How the product goes with the build in the PC Builder; see useBuildFit. */
export const FitBadge = ({ fit, className }) => {
  if (!fit) return null;
  const { icon: Icon, label, className: tone } = FIT[fit.status];
  return (
    <span
      title={fit.message}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold',
        tone,
        className,
      )}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
};

const ROUND = 'grid place-items-center rounded-full border p-2 shadow-sm transition-colors';

export const WishlistButton = ({ isSaved, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={isSaved ? 'Remove from wishlist' : 'Add to wishlist'}
    aria-pressed={isSaved}
    className={cn(
      ROUND,
      'bg-surface/95 hover:border-danger hover:text-danger-700',
      isSaved ? 'border-danger text-danger-700' : 'border-border text-text-secondary',
    )}
  >
    <Heart className={cn('h-4 w-4', isSaved && 'fill-danger')} aria-hidden="true" />
  </button>
);

/** Picks a product for the comparison, or takes it out. */
export function useCompare(product) {
  const isCompared = useCompareStore((s) => s.has(product.id));
  const toggle = useCompareStore((s) => s.toggle);
  const toggleCompare = () => {
    const problem = toggle(product);
    if (problem) toast.error(problem, { id: 'compare' });
  };
  return { isCompared, toggleCompare };
}

export const CompareButton = ({ product }) => {
  const { isCompared, toggleCompare } = useCompare(product);
  return (
    <button
      type="button"
      onClick={toggleCompare}
      aria-label={isCompared ? 'Remove from comparison' : 'Add to comparison'}
      aria-pressed={isCompared}
      title="Compare"
      className={cn(
        ROUND,
        isCompared
          ? 'border-accent-500 bg-accent-500 text-white hover:bg-accent-600'
          : 'border-border bg-surface/95 text-text-secondary hover:border-accent-500 hover:text-accent-600',
      )}
    >
      <Scale className="h-4 w-4" aria-hidden="true" />
    </button>
  );
};

const BUTTON =
  'items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

export const AddToCartButton = ({ product, adding, onClick, className }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={adding || !product.in_stock}
    className={cn(BUTTON, 'flex bg-accent-500 text-white hover:bg-accent-600', className)}
  >
    {adding ? (
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
    ) : (
      <ShoppingCart className="h-4 w-4" aria-hidden="true" />
    )}
    {adding ? 'Adding…' : 'Add to cart'}
  </button>
);

/** `className` has to say how it is displayed: flex, or hidden on phones. */
export const BuyNowButton = ({ buying, onClick, className }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={buying}
    className={cn(
      BUTTON,
      'border border-accent-500 bg-surface text-accent-600 hover:bg-accent-50',
      className,
    )}
  >
    {buying && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
    Buy now
  </button>
);
