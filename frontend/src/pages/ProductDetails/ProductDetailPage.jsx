// ProductDetailPage — gallery, price, stock, specs, reviews, add-to-cart.
// Spec §2.7.
//
// Module 7 additions:
//   - debounced trackView(slug) call 500ms after slug change
//   - Similar Products carousel
//   - Frequently Bought Together carousel
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Shield,
  Truck,
  Package,
  Wrench,
  Heart,
  ShoppingCart,
  Plus,
  Minus,
  Scale,
  Store,
  Zap,
  Loader2,
  ChevronRight,
} from 'lucide-react';
import toast from 'react-hot-toast';

import NotFoundPage from '@pages/NotFound/NotFoundPage';
import ErrorState from '@components/common/ErrorState';
import PageMeta from '@components/common/PageMeta';
import Skeleton from '@components/common/Skeleton';
import ImageGallery from '@/components/products/ImageGallery';
import PriceDisplay from '@/components/products/PriceDisplay';
import StarRating from '@/components/products/StarRating';
import StockAlert from '@components/products/StockAlert';
import StockBadge from '@/components/products/StockBadge';
import ProductSpecsTable from '@/components/products/ProductSpecsTable';
import ReviewsList from '@/components/products/ReviewsList';
import RecommendationCarousel from '@/components/recommendation/RecommendationCarousel';
import CompareSimilarTable from '@/components/products/CompareSimilarTable';
import CompareTray from '@components/products/CompareTray';
import { FitBadge, useCompare } from '@components/products/ProductBits';
import { productService } from '@/services/productService';
import { recommendationService } from '@services/recommendationService';
import { FLAT_SHIPPING_FEE } from '@utils/constants';
import { cn } from '@utils/cn';
import { formatPrice } from '@/utils/formatters';
import { paths } from '@/routes/routePaths';
import { getSessionKey } from '@utils/sessionKey';
import { slotsForCategory, slotsToMatch } from '@utils/pcSlots';
import { MY_BUILD, showSpec } from '@utils/shopFilters';
import { categoryLook } from '@utils/categoryLooks';
import { breadcrumbs, graph, productFacts } from '@utils/structuredData';
import { useBuildFit } from '@hooks/useBuildFit';
import { usePCBuilder } from '@hooks/usePCBuilder';
import { useProductActions } from '@hooks/useProductActions';

/** The last one is for PC parts only. */
const TABS = [
  { id: 'specs', label: 'Specifications' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'compatibility', label: 'Compatibility' },
];

const structuredData = (product) => {
  const path = paths.productDetail(product.slug);
  const shop = paths.products();
  return graph(
    productFacts(product, path),
    breadcrumbs([
      { name: 'Shop', path: shop },
      { name: product.category.name, path: `${shop}?category=${product.category.slug}` },
      { name: product.name, path },
    ]),
  );
};

/** A new product starts with a fresh page: quantity, tab, image, carousels. */
const ProductDetailPage = () => {
  const { slug } = useParams();
  return <ProductDetail key={slug} slug={slug} />;
};

const ProductDetail = ({ slug }) => {
  const navigate = useNavigate();
  const { hash } = useLocation();

  const { data: product, isLoading, error, refetch } = useQuery({
    queryKey: ['product', slug],
    queryFn: () => productService.detail(slug),
  });

  const [qty, setQty] = useState(1);
  // The rating on a product card links to `#reviews`.
  const [tab, setTab] = useState(hash === '#reviews' ? 'reviews' : 'specs');
  useEffect(() => {
    if (product && hash) document.getElementById('product-tabs')?.scrollIntoView();
  }, [product, hash]);

  // Module 7: debounced trackView(slug) — 500ms after slug change.
  // 500ms is enough to absorb React StrictMode's intentional double-mount
  // while still firing the view event before the user navigates away.
  useEffect(() => {
    if (!slug) return undefined;
    const sessionKey = getSessionKey();
    const timer = setTimeout(() => {
      recommendationService.trackView(slug, { sessionKey }).catch(() => {
        // Tracking failures are non-critical; do not surface to the user.
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [slug]);

  const setBuilderSlot = usePCBuilder((s) => s.setSlot);
  const builderParts = usePCBuilder((s) => s.parts);

  const effectiveStock = product?.stock_quantity ?? qty;
  const maxQty = Math.max(1, effectiveStock || 1);
  const clampedQty = Math.min(Math.max(1, qty), maxQty);
  const inStock = (product?.stock_quantity ?? 0) > 0;

  const { isSaved, adding, buying, addToCart, buyNow, toggleWishlist } = useProductActions(
    product,
    clampedQty,
  );

  if (isLoading) {
    return (
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-10 lg:px-8">
        <Skeleton className="aspect-square w-full sm:aspect-[4/3]" rounded="rounded-xl" />
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    );
  }

  if (error?.response?.status === 404) return <NotFoundPage />;

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-3 py-8 sm:px-5">
        <ErrorState
          title="Couldn't load this product"
          description="There was a problem fetching this product. Please try again."
          onRetry={refetch}
        >
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="mt-3 text-xs font-medium text-accent-500 hover:text-accent-600"
          >
            ← Back to shop
          </button>
        </ErrorState>
      </div>
    );
  }

  // A PC part can go into the build of the PC Builder.
  const builderSlots = slotsForCategory(product.category);
  // The first free one of two memory or SSD slots, else replace the first.
  const builderSlotDescriptor =
    builderSlots.find((slot) => !builderParts[slot.key]) ?? builderSlots[0] ?? null;
  const builderSlotKey = builderSlotDescriptor?.key;
  const showBuilderCta = Boolean(builderSlotDescriptor);
  const tabs = showBuilderCta ? TABS : TABS.slice(0, -1);
  const handleAddToBuild = () => {
    setBuilderSlot(builderSlotKey, product);
    toast.success(`Added to your PC build — ${builderSlotDescriptor.label}`);
  };

  const rating = Number(product.average_rating);
  const reviewCount = product.review_count ?? 0;
  const showReviews = () => {
    setTab('reviews');
    document.getElementById('product-tabs')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageMeta
        title={product.name}
        description={`${formatPrice(product.effective_price)}, ${inStock ? 'in stock' : 'out of stock'}. ${product.short_description || `${product.name} on PCCraft Marketplace.`}`}
        path={paths.productDetail(slug)}
        data={structuredData(product)}
      />
      <nav
        aria-label="Breadcrumb"
        className="mb-4 flex items-center gap-x-2 overflow-hidden whitespace-nowrap text-sm text-text-secondary"
      >
        <Link to={paths.products()} className="hover:text-accent-600">
          Shop
        </Link>
        {product.category && (
          <>
            <span aria-hidden="true">/</span>
            <Link
              to={`/products?category=${product.category.slug}`}
              className="hover:text-accent-600"
            >
              {product.category.name}
            </Link>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="truncate text-text-primary">
          {product.name}
        </span>
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
        <ImageGallery
          images={product.images || []}
          alt={product.name}
          category={product.category}
        />

        <div className="flex min-w-0 flex-col gap-5">
          <div>
            {product.brand && (
              <Link
                to={`/products?brand=${product.brand.slug}`}
                className="text-xs font-bold uppercase tracking-wider text-text-secondary hover:text-accent-600"
              >
                {product.brand.name}
              </Link>
            )}
            <h1 className="mt-1 text-2xl font-bold leading-tight text-text-primary sm:text-3xl">
              {product.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              {reviewCount > 0 ? (
                <button
                  type="button"
                  onClick={showReviews}
                  className="inline-flex items-center gap-1.5 text-text-secondary hover:text-accent-600"
                >
                  <StarRating value={rating} size="sm" readOnly />
                  <span className="font-semibold text-text-primary">{rating.toFixed(1)}</span>
                  <span className="underline underline-offset-2">
                    {reviewCount} review{reviewCount === 1 ? '' : 's'}
                  </span>
                </button>
              ) : (
                <span className="text-text-secondary">No reviews yet</span>
              )}
              <StockBadge
                stock_status={product.stock_status}
                stock_quantity={product.stock_quantity}
              />
            </div>
          </div>

          {product.short_description && (
            <p className="text-base text-text-secondary">{product.short_description}</p>
          )}

          <div>
            <PriceDisplay
              base_price={product.base_price}
              discounted_price={product.discounted_price}
              effective_price={product.effective_price}
              discount_percent={product.discount_percent}
              size="lg"
            />
            {product.discount_percent > 0 && (
              <p className="mt-1 text-sm font-medium text-success-700">
                You save {formatPrice(product.base_price - product.effective_price)}
              </p>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {inStock && (
                <div className="flex h-11 items-center rounded-lg border border-border bg-surface">
                  <button
                    type="button"
                    onClick={() => setQty(Math.max(1, clampedQty - 1))}
                    disabled={clampedQty <= 1}
                    className="grid h-full w-11 place-items-center rounded-l-lg hover:bg-bg-muted disabled:opacity-40"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span
                    aria-live="polite"
                    className="min-w-8 text-center text-sm font-semibold tabular-nums"
                  >
                    {clampedQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty(Math.min(maxQty, clampedQty + 1))}
                    disabled={clampedQty >= maxQty}
                    className="grid h-full w-11 place-items-center rounded-r-lg hover:bg-bg-muted disabled:opacity-40"
                    aria-label="Increase quantity"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
              <p className="min-w-0 flex-1 text-sm text-text-secondary">
                {inStock ? (
                  <>
                    {product.stock_quantity} in stock · subtotal{' '}
                    <span className="whitespace-nowrap font-semibold text-text-primary">
                      {formatPrice(product.effective_price * clampedQty)}
                    </span>
                  </>
                ) : (
                  'Sold out at the moment.'
                )}
              </p>
              <button
                type="button"
                onClick={toggleWishlist}
                aria-label={isSaved ? 'Remove from wishlist' : 'Add to wishlist'}
                aria-pressed={isSaved}
                className={cn(
                  'grid h-11 w-11 shrink-0 place-items-center rounded-lg border transition-colors',
                  isSaved
                    ? 'border-danger bg-danger/10 text-danger-700 hover:bg-danger/15'
                    : 'border-border bg-surface text-text-primary hover:border-danger hover:text-danger-700',
                )}
              >
                <Heart
                  className={cn('h-5 w-5', isSaved && 'fill-danger')}
                  aria-hidden="true"
                />
              </button>
              <CompareToggle product={product} />
            </div>

            {inStock ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={addToCart}
                  disabled={adding}
                  className="inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-accent-500 px-3 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {adding ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                  )}
                  {adding ? 'Adding…' : 'Add to cart'}
                </button>
                <button
                  type="button"
                  onClick={buyNow}
                  disabled={buying}
                  className="inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-accent-500 bg-surface px-3 text-sm font-semibold text-accent-600 transition-colors hover:bg-accent-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {buying ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="h-4 w-4" aria-hidden="true" />
                  )}
                  Buy now
                </button>
              </div>
            ) : (
              <StockAlert slug={slug} />
            )}

            {showBuilderCta && (
              <button
                type="button"
                onClick={handleAddToBuild}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent-50 px-3 text-sm font-semibold text-accent-700 transition-colors hover:bg-accent-100"
              >
                <Wrench className="h-4 w-4" aria-hidden="true" />
                Add to my PC build
              </button>
            )}
            <BuildFit product={product} />
          </div>

          <ul className="divide-y divide-border rounded-xl border border-border bg-surface text-sm">
            {product.vendor?.store_slug && (
              <Fact icon={Store}>
                Sold by{' '}
                <Link
                  to={paths.vendorPublic(product.vendor.store_slug)}
                  className="font-semibold text-accent-600 hover:underline"
                >
                  {product.vendor.store_name}
                </Link>
              </Fact>
            )}
            <Fact icon={Truck}>Flat ৳{FLAT_SHIPPING_FEE} delivery, with cash on delivery if you like</Fact>
            <Fact icon={Package}>7-day returns if something is wrong</Fact>
            {product.warranty_months > 0 && (
              <Fact icon={Shield}>{product.warranty_months} months warranty</Fact>
            )}
          </ul>

          <ProductDescription description={product.description} />
        </div>
      </div>

      <div id="product-tabs" className="mt-10 scroll-mt-28 border-b border-border">
        <div role="tablist" aria-label="Product information" className="flex gap-6 overflow-x-auto">
          {tabs.map(({ id, label }, i) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="product-tab-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => {
                const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                if (!step) return;
                const target = tabs[(i + step + tabs.length) % tabs.length].id;
                setTab(target);
                document.getElementById(`tab-${target}`).focus();
              }}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-1 pb-3 text-sm font-semibold transition-colors',
                tab === id
                  ? 'border-accent-500 text-accent-600'
                  : 'border-transparent text-text-secondary hover:text-text-primary',
              )}
            >
              {label}
              {id === 'reviews' && reviewCount > 0 && ` (${reviewCount})`}
            </button>
          ))}
        </div>
      </div>

      <div
        id="product-tab-panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className="mt-6"
      >
        {tab === 'specs' && <ProductSpecsTable product={product} />}
        {tab === 'reviews' && (
          <ReviewsList productSlug={product.slug} productName={product.name} />
        )}
        {tab === 'compatibility' && (
          <CompatibilityTab product={product} slot={builderSlotDescriptor} />
        )}
      </div>

      <CompareSimilarTable
        currentProduct={product}
        fetchSimilar={() => recommendationService.getSimilar(slug, { limit: 10 })}
      />

      {/* Each loads on its own, so one can fail without the other. */}
      <div className="mt-6">
        <RecommendationCarousel
          inset={false}
          title="Similar products"
          fetchFn={() => recommendationService.getSimilar(slug, { limit: 10 })}
        />
        <RecommendationCarousel
          inset={false}
          title="Goes well with this"
          fetchFn={() => recommendationService.getFrequentlyBoughtTogether(slug, { limit: 10 })}
        />
      </div>
      <CompareTray />
    </div>
  );
};

const CompareToggle = ({ product }) => {
  const { isCompared, toggleCompare } = useCompare(product);
  return (
    <button
      type="button"
      onClick={toggleCompare}
      aria-label={isCompared ? 'Remove from comparison' : 'Add to comparison'}
      aria-pressed={isCompared}
      title="Compare"
      className={cn(
        'grid h-11 w-11 shrink-0 place-items-center rounded-lg border transition-colors',
        isCompared
          ? 'border-accent-500 bg-accent-500 text-white'
          : 'border-border bg-surface text-text-primary hover:border-accent-500 hover:text-accent-600',
      )}
    >
      <Scale className="h-5 w-5" aria-hidden="true" />
    </button>
  );
};

const Fact = ({ icon: Icon, children }) => (
  <li className="flex items-center gap-3 px-4 py-3 text-text-primary">
    <Icon className="h-4 w-4 shrink-0 text-accent-600" aria-hidden="true" />
    <span>{children}</span>
  </li>
);

export default ProductDetailPage;

const FIT_PANEL = {
  IN_BUILD: 'border-accent-200 bg-accent-50',
  OK: 'border-success/30 bg-success/5',
  WARNING: 'border-warning/40 bg-warning/5',
  ERROR: 'border-danger/30 bg-danger/5',
};

/** How the product goes with the build in the PC Builder, if there is one. */
const BuildFit = ({ product }) => {
  const fit = useBuildFit([product])[product.id];
  if (!fit) return null;
  return (
    <div className={cn('rounded-lg border p-3 text-sm', FIT_PANEL[fit.status])}>
      <div className="flex items-center justify-between gap-3">
        <FitBadge fit={fit} />
        <Link to={paths.pcBuilder()} className="font-medium text-accent-600 hover:underline">
          Open my build
        </Link>
      </div>
      <p className="mt-2 text-text-primary">{fit.message}</p>
      {fit.status === 'ERROR' && (
        <Link
          to={`${paths.products()}?category=${product.category.slug}&fits=${MY_BUILD}`}
          className="mt-1 inline-block font-medium text-accent-600 hover:underline"
        >
          Show the ones that fit
        </Link>
      )}
    </div>
  );
};

/** What the PC Builder looks at, and which parts go with this one. */
const CompatibilityTab = ({ product, slot }) => {
  const labels = Object.fromEntries(
    (product.category.spec_template ?? []).map(({ key, label }) => [key, label]),
  );
  const specs = slot.specKeys.filter(
    (key) => ![undefined, null, ''].includes(product.specs?.[key]),
  );
  const partners = slotsToMatch(product.category);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="checked-specs">
        <h3 id="checked-specs" className="font-semibold text-text-primary">
          What the PC Builder checks
        </h3>
        {specs.length > 0 ? (
          <dl className="mt-3 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface text-sm">
            {specs.map((key) => (
              <div key={key} className="flex gap-4 px-4 py-2.5">
                <dt className="w-2/5 text-text-secondary">{labels[key] ?? key}</dt>
                <dd className="flex-1 font-medium text-text-primary">
                  {showSpec(product.specs[key])}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-text-secondary">
            The vendor hasn’t given the specs that would be needed.
          </p>
        )}
      </section>
      {partners.length > 0 && (
        <section aria-labelledby="matching-parts">
          <h3 id="matching-parts" className="font-semibold text-text-primary">
            Parts that go with it
          </h3>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {partners.map(({ key, label, categorySlug }) => {
              const { icon: Icon, text } = categoryLook(categorySlug);
              return (
                <li key={key}>
                  <Link
                    to={`${paths.products()}?category=${categorySlug}&fits=${product.id}`}
                    className="flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm font-medium text-text-primary hover:border-accent-500 hover:text-accent-600"
                  >
                    <Icon className={cn('h-5 w-5', text)} aria-hidden="true" />
                    {label.replace(/ \(.*/, '')}
                    <ChevronRight className="ml-auto h-4 w-4" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};

/** The vendor's long text; blank lines separate paragraphs. */
const ProductDescription = ({ description }) => {
  const text = (description || '').trim();
  if (!text) return null;
  return (
    <section aria-labelledby="about-product">
      <h2 id="about-product" className="text-base font-semibold text-text-primary">
        About this product
      </h2>
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-text-secondary">
        {text.split(/\n\s*\n+/).map((paragraph, i) => (
          <p key={i} className="whitespace-pre-line">
            {paragraph.trim()}
          </p>
        ))}
      </div>
    </section>
  );
};
