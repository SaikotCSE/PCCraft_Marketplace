// ProductRow — a product in a list: less picture than a card, but with the
// specs that people compare.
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
import { showSpec } from '@utils/shopFilters';

/** Takes the same as ProductCard. */
const ProductRow = ({ product, fit }) => {
  const { isSaved, adding, buying, addToCart, buyNow, toggleWishlist } = useProductActions(product);
  const { slug, name, short_description, highlights } = product;

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-3 transition-shadow hover:shadow-lg sm:p-4 md:flex-row">
      <div className="flex min-w-0 flex-1 gap-3 sm:gap-4">
        <Link
          to={`/products/${slug}`}
          aria-hidden="true"
          tabIndex={-1}
          className="block h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-bg-muted sm:h-36 sm:w-36"
        >
          <ProductImage src={product.primary_image} category={product.category} />
        </Link>

        <div className="min-w-0 flex-1">
          <Origin product={product} />
          <h3 className="mt-1 font-semibold text-text-primary">
            <Link to={`/products/${slug}`} className="line-clamp-2 hover:text-accent-600">
              {name}
            </Link>
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <Rating product={product} />
            <StockNote product={product} />
            <FitBadge fit={fit} />
          </div>
          {highlights?.length > 0 ? (
            <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {highlights.map(({ label, value }) => (
                <div key={label} className="flex min-w-0 gap-1.5">
                  <dt className="shrink-0 text-text-secondary">{label}:</dt>
                  <dd className="truncate font-medium text-text-primary">{showSpec(value)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 line-clamp-2 text-sm text-text-secondary">{short_description}</p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border pt-3 md:w-44 md:flex-col md:items-stretch md:border-l md:border-t-0 md:pl-4 md:pt-0">
        <PriceDisplay product={product} size="md" className="mr-auto md:mr-0" />
        <div className="flex gap-2 md:order-last md:mt-auto">
          <WishlistButton isSaved={isSaved} onClick={toggleWishlist} />
          <CompareButton product={product} />
        </div>
        <AddToCartButton
          product={product}
          adding={adding}
          onClick={addToCart}
          className="w-full sm:w-auto sm:px-4 md:w-full"
        />
        {product.in_stock && (
          <BuyNowButton buying={buying} onClick={buyNow} className="hidden sm:flex sm:px-4 md:w-full" />
        )}
      </div>
    </article>
  );
};

export default ProductRow;
