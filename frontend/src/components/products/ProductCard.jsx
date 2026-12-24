// ProductCard — a product in a grid or a carousel.
//
// `product` is a ProductListSerializer row; every list endpoint sends those.
import { Link } from 'react-router-dom';

import PriceDisplay from '@components/products/PriceDisplay';
import {
  AddToCartButton,
  BuyNowButton,
  CompareButton,
  FitBadge,
  Origin,
  Rating,
  StockNote,
  WishlistButton,
} from '@components/products/ProductBits';
import ProductImage from '@components/products/ProductImage';
import { useProductActions } from '@hooks/useProductActions';
import { STOCK_STATUS } from '@utils/constants';

/** `fit`: how it goes with the build in the PC Builder, from useBuildFit. */
const ProductCard = ({ product, fit }) => {
  const { isSaved, adding, buying, addToCart, buyNow, toggleWishlist } = useProductActions(product);
  const { slug, name, discount_percent } = product;

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface transition-shadow hover:shadow-lg">
      <div className="relative">
        <Link to={`/products/${slug}`} className="block aspect-square overflow-hidden bg-bg-muted">
          <ProductImage
            src={product.primary_image}
            alt={name}
            category={product.category}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </Link>

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {product.is_featured && (
            <span className="rounded-full bg-accent-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
              Featured
            </span>
          )}
          {discount_percent > 0 && (
            <span
              className="rounded-full bg-danger-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm"
              aria-label={`${discount_percent} percent off`}
            >
              -{discount_percent}%
            </span>
          )}
        </div>
        <div className="absolute right-2 top-2 flex flex-col gap-1.5">
          <WishlistButton isSaved={isSaved} onClick={toggleWishlist} />
          <CompareButton product={product} />
        </div>
        <FitBadge fit={fit} className="absolute bottom-2 left-2 shadow-sm" />
      </div>

      {/* Every card has the same rows, so prices and buttons line up. */}
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <Origin product={product} />
        <h3 className="mt-1 text-sm font-semibold text-text-primary">
          <Link to={`/products/${slug}`} className="line-clamp-2 min-h-10 hover:text-accent-600">
            {name}
          </Link>
        </h3>

        <div className="mt-1.5 flex min-h-4 flex-wrap items-center justify-between gap-x-2 text-xs">
          <Rating product={product} />
          {!product.review_count && product.stock_status === STOCK_STATUS.IN_STOCK && (
            <span className="text-text-secondary">No reviews yet</span>
          )}
          <StockNote product={product} />
        </div>

        <PriceDisplay product={product} showPercent={false} className="mt-2" />

        <div className="mt-auto flex items-center gap-2 pt-3">
          <AddToCartButton
            product={product}
            adding={adding}
            onClick={addToCart}
            className="flex-1"
          />
          {/* On phones two cards share the width; the product page has it too. */}
          {product.in_stock && (
            <BuyNowButton buying={buying} onClick={buyNow} className="hidden flex-1 sm:flex" />
          )}
        </div>
      </div>
    </article>
  );
};

export default ProductCard;
