// ProductDetailPage — gallery, price, stock, specs, reviews, add-to-cart.
// Spec §2.7.
//
// Module 7 additions:
//   - debounced trackView(slug) call 500ms after slug change
//   - Similar Products carousel
//   - Frequently Bought Together carousel
//
// Density & typography pass (2026-07):
//   - Information density tightened across the page to match Newegg's
//     product-detail rhythm: smaller headings, tighter gaps, smaller
//     buttons, and more compact spec rows. Page padding reduced from
//     `py-8` to `py-4`; card gaps reduced from `gap-8` to `gap-5`.
//   - Adds a thin "key-value strip" (price · stock · shipping ·
//     warranty) so the buying decision surfaces in one glance.
import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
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
  Store,
  FileText,
  Zap,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { usePageTitle } from '@/hooks/usePageTitle';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import ImageGallery from '@/components/products/ImageGallery';
import PriceDisplay from '@/components/products/PriceDisplay';
import StockBadge from '@/components/products/StockBadge';
import ProductSpecsTable from '@/components/products/ProductSpecsTable';
import ReviewsList from '@/components/products/ReviewsList';
import RecommendationCarousel from '@/components/recommendation/RecommendationCarousel';
import CompareSimilarTable from '@/components/products/CompareSimilarTable';
import { productService } from '@/services/productService';
import { recommendationService } from '@services/recommendationService';
import { formatPrice } from '@/utils/formatters';
import { paths } from '@/routes/routePaths';
import { getSessionKey } from '@utils/sessionKey';
import {
  getBuilderSlotForCategory,
  getBuilderSlotDescriptor,
  isBuilderCategory,
} from '@utils/builderSlots';
import { usePCBuilder } from '@hooks/usePCBuilder';
import { useWishlistStore } from '@context/useWishlistStore';
import { useBuyNow } from '@hooks/useBuyNow';
import { useCartStore } from '@context/useCartStore';

const ProductDetailPage = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  usePageTitle(`Product · PCCraft`);

  const { data: product, isLoading, isError } = useQuery({
    queryKey: ['product', slug],
    queryFn: () => productService.detail(slug),
    enabled: Boolean(slug),
  });

  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState('specs');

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

  // Module 8 — PC Builder integration. Read the `setSlot` setter from the
  // Zustand store unconditionally so React's Rules of Hooks are satisfied
  // (it must run before any early-return below). The setter is stable
  // across renders so subscribing to it directly avoids re-rendering on
  // every unrelated slot change in the build.
  const setBuilderSlot = usePCBuilder((s) => s.setSlot);

  // Wishlist heart — subscribe to the store so the icon reflects the saved
  // state immediately. The store's `toggle` handles anonymous local add and
  // authenticated server round-trip in one call.
  const hasInWishlist = useWishlistStore((s) =>
    product?.id ? s.has(product.id) : false,
  );
  const toggleWishlist = useWishlistStore((s) => s.toggle);

  // ----- Buy-now wiring ---------------------------------------------------
  // "Buy now" is a one-click path that bypasses the cart + checkout review
  // step. The full flow lives in `useBuyNow` so the same handler can be
  // reused on listing cards (`ProductCard`) without copy-paste.
  //
  // qty math is lifted above the hook call so `quantity` is always
  // initialized — early-return branches below (isLoading / isError /
  // !product) still get a stable value, and `useBuyNow` tolerates a
  // nullish `product` via its internal `product?.id` guard.
  const effectiveStock = product?.stock_quantity ?? qty;
  const maxQty = Math.max(1, effectiveStock || 1);
  const clampedQty = Math.min(Math.max(1, qty), maxQty);
  const inStock = (product?.stock_quantity ?? 0) > 0;

  // Cart-store hook — wired into handleAddToCart below so the
  // optimistic local insert + server POST + rollback on failure
  // all live in one place. The store handles fetching the
  // authoritative totals after the server confirms.
  const addItem = useCartStore((s) => s.addItem);
  const [adding, setAdding] = useState(false);

  const { buyNow: handleBuyNow, buying } = useBuyNow({
    product,
    quantity: clampedQty,
  });

  if (isLoading) {
    return (
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-3 py-4 sm:px-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:px-6">
        <Skeleton className="aspect-square w-full rounded-lg" />
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-3xl px-3 py-8 sm:px-5">
        <ErrorState
          title="Couldn't load this product"
          description="There was a problem fetching this product. Please try again."
          onRetry={() => window.location.reload()}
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

  if (!product) {
    // Treat "product is null" as a true 404 — route to the global NotFound page
    // per spec §Module 12 "404 handling" rule.
    navigate(paths.notFound(), { replace: true });
    return null;
  }

  const handleAddToCart = async () => {
    if (!product?.id || adding || !inStock) return;
    setAdding(true);
    try {
      // The store handles optimistic local insert + server POST +
      // fetch() of authoritative totals + rollback on failure.
      await addItem({ product_id: product.id, quantity: clampedQty });
      toast.success(`${product.name} × ${clampedQty} added to cart`);
    } catch (err) {
      const detail = err?.response?.data;
      const friendly =
        (typeof detail?.error?.message === 'string' && detail.error.message) ||
        (typeof detail?.message === 'string' && detail.message) ||
        (typeof detail?.detail === 'string' && detail.detail) ||
        (typeof err?.message === 'string' && err.message) ||
        'Could not add to cart. Please try again.';
      toast.error(friendly);
    } finally {
      setAdding(false);
    }
  };
  const handleWishlist = async () => {
    if (!product?.id) return;
    const willAdd = !hasInWishlist;
    try {
      await toggleWishlist(product.id);
      toast.success(
        willAdd
          ? `${product.name} added to wishlist`
          : `${product.name} removed from wishlist`,
      );
    } catch (err) {
      toast.error(
        err?.response?.data?.error?.message ||
          'Could not update your wishlist. Please try again.',
      );
    }
  };

  // ----- Buy-now handler comes from useBuyNow() (see above).

  // Module 8 — PC Builder integration. When the product's category maps
  // to one of the 11 builder slots we expose a secondary CTA that fills
  // that slot in the user's anonymous / authenticated build via the
  // Zustand `usePCBuilder` store. The 500ms debounced compatibility
  // re-check inside the store fires automatically.
  // NOTE: `setBuilderSlot` is bound earlier in the component (before any
  // early-return) to satisfy the Rules of Hooks — React requires hooks
  // to be called in the same order every render.
  const builderSlotKey = getBuilderSlotForCategory(product.category);
  const builderSlotDescriptor = getBuilderSlotDescriptor(product.category);
  const showBuilderCta = isBuilderCategory(product.category) && Boolean(product.id);
  const handleAddToBuild = () => {
    if (!builderSlotKey || !product?.id) return;
    // Pass a slim product snapshot so SlotCard / BuildSummary can render
    // the slot without an extra round-trip. The store tolerates a null
    // snapshot (it only hydrates slotProducts when given one).
    setBuilderSlot(builderSlotKey, String(product.id), {
      id: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand,
      category: product.category,
      effective_price: product.effective_price,
      base_price: product.base_price,
      primary_image_url: product.primary_image_url,
    });
    toast.success(
      `Added to your PC build — ${builderSlotDescriptor?.label || builderSlotKey}`,
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-3 py-4 sm:px-5 lg:px-6">
      {/* Breadcrumb — single tight line */}
      <nav className="mb-3 flex flex-wrap items-center gap-x-1.5 text-[11px] text-text-secondary">
        <Link to="/products" className="hover:text-accent-500">
          Shop
        </Link>
        {product.category && (
          <>
            <span className="text-text-secondary/50">/</span>
            <Link
              to={`/products?category=${product.category.slug}`}
              className="hover:text-accent-500"
            >
              {product.category.name}
            </Link>
          </>
        )}
        <span className="text-text-secondary/50">/</span>
        <span className="truncate text-text-primary">{product.name}</span>
      </nav>

      {/* ====================================================================
          HERO — gallery left (4:3 main + side thumb strip), meta + actions
          right. Tight 4px-grid alignment, max title size text-xl.
          ==================================================================== */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
        <ImageGallery images={product.images || []} alt={product.name} />

        <div className="flex flex-col gap-3">
          {/* Brand + title — stacked, very tight leading */}
          <div className="space-y-0.5">
            {product.brand && (
              <Link
                to={`/products?brand=${product.brand.slug}`}
                className="text-[10px] font-bold uppercase tracking-[0.08em] text-text-secondary hover:text-accent-500"
              >
                {product.brand.name}
              </Link>
            )}
            <h1 className="text-base font-semibold leading-snug text-text-primary sm:text-lg">
              {product.name}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
              <StockBadge
                stock_status={product.stock_status}
                stock_quantity={product.stock_quantity}
              />
              {product.warranty_months > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] text-text-secondary">
                  <Shield className="h-3 w-3" />
                  {product.warranty_months}-mo warranty
                </span>
              )}
            </div>
          </div>

          {/* Price card — single bordered block, tight spacing */}
          <div className="rounded-md border border-border bg-surface px-3 py-2">
            <PriceDisplay
              base_price={product.base_price}
              discounted_price={product.discounted_price}
              effective_price={product.effective_price}
              discount_percent={product.discount_percent}
              size="lg"
            />
            {product.short_description && (
              <p className="mt-1 text-[11px] leading-snug text-text-secondary">
                {product.short_description}
              </p>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-text-secondary">
              <span>
                You save{' '}
                <span className="font-semibold text-text-primary">
                  {formatPrice(
                    Math.max(
                      0,
                      (product.base_price || 0) - (product.effective_price || 0),
                    ),
                  )}
                </span>
              </span>
              <span className="text-text-secondary/50">·</span>
              <span className="inline-flex items-center gap-1">
                <Truck className="h-3 w-3 text-accent-500" />
                Free shipping
              </span>
              <span className="text-text-secondary/50">·</span>
              <span className="inline-flex items-center gap-1">
                <Package className="h-3 w-3 text-accent-500" />
                7-day returns
              </span>
            </div>
          </div>

          {/* Vendor pill — only if present */}
          {product.vendor?.store_slug && (
            <Link
              to={`/vendors/${product.vendor.store_slug}`}
              className="inline-flex w-fit items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-text-primary hover:border-accent-300"
            >
              <Store className="h-3 w-3" />
              Sold by {product.vendor.store_name}
            </Link>
          )}

          {/* Action cluster — qty + add-to-cart + wishlist + builder. */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex h-8 items-center overflow-hidden rounded-md border border-border">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="px-1.5 hover:bg-bg-muted"
                aria-label="Decrease quantity"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="min-w-7 border-x border-border px-2 text-center text-[11px] font-semibold">
                {clampedQty}
              </span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                className="px-1.5 hover:bg-bg-muted"
                aria-label="Increase quantity"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleAddToCart}
              disabled={!inStock || adding}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md bg-accent-500 px-3 text-xs font-semibold text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {adding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShoppingCart className="h-3.5 w-3.5" />
              )}
              {inStock ? (adding ? 'Adding…' : 'Add to cart') : 'Out of stock'}
            </button>

            {/* Buy-now: one-click path that seeds the cart, picks the
                default address, places a COD order, and bounces to the
                order-detail page. Disabled when out of stock or while
                the network round-trip is in flight. */}
            <button
              type="button"
              onClick={handleBuyNow}
              disabled={!inStock || buying}
              aria-label="Buy now with cash on delivery"
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-accent-500 bg-surface px-3 text-xs font-semibold text-accent-600 transition-colors hover:bg-accent-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {buying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              {buying ? 'Placing…' : 'Buy now'}
            </button>

            <button
              type="button"
              onClick={handleWishlist}
              aria-label={hasInWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
              aria-pressed={hasInWishlist}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                hasInWishlist
                  ? 'border-danger bg-danger/10 text-danger hover:bg-danger/15'
                  : 'border-border text-text-primary hover:border-danger hover:text-danger'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${hasInWishlist ? 'fill-danger' : ''}`} />
            </button>

            {showBuilderCta && (
              <button
                type="button"
                onClick={handleAddToBuild}
                aria-label={`Use in PC Builder as ${builderSlotDescriptor?.label || 'component'}`}
                title={`Use in PC Builder as ${builderSlotDescriptor?.label || 'component'}`}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-accent-300 bg-accent-50 px-2 text-[11px] font-semibold text-accent-700 transition-colors hover:bg-accent-100"
              >
                <Wrench className="h-3 w-3" />
                PC Builder
              </button>
            )}
          </div>

          {inStock && (
            <p className="text-[11px] text-text-secondary">
              {product.stock_quantity} in stock · subtotal{' '}
              {formatPrice(product.effective_price * clampedQty)}
            </p>
          )}

          {/* Vendor long description, kept slim so it never inflates the
              right column. */}
          <ProductDescriptionCard description={product.description} />
        </div>
      </div>

      {/* ====================================================================
          TABS — smaller text, tighter underline gap, slimmer border.
          ==================================================================== */}
      <div className="mt-4 border-b border-border">
        <nav className="flex gap-4">
          {['specs', 'reviews', 'compatibility'].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`-mb-px border-b-2 px-1 pb-1.5 text-xs font-medium capitalize transition-colors ${
                tab === id
                  ? 'border-accent-500 text-accent-500'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {id === 'specs'
                ? 'Specifications'
                : id === 'reviews'
                  ? 'Reviews'
                  : 'Compatibility'}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-3">
        {tab === 'specs' && (
          <ProductSpecsTable
            specs={product.specs || {}}
            specTemplate={product.category?.spec_template || null}
            groupBy
          />
        )}
        {tab === 'reviews' && (
          <ReviewsList
            productSlug={product.slug}
            productName={product.name}
          />
        )}
        {tab === 'compatibility' && (
          <CompatibilityTab
            product={product}
            builderSlotDescriptor={builderSlotDescriptor}
            builderSlotKey={builderSlotKey}
            showBuilderCta={showBuilderCta}
            onAddToBuild={handleAddToBuild}
          />
        )}
      </div>

      {/* Inline side-by-side comparison: the current product vs the
          next four similar products in the same category. Rendered
          above the recommendation carousels so it sits in the same
          vertical scanline as the rest of the detail surface. */}
      <CompareSimilarTable
        currentProduct={product}
        fetchSimilar={() => recommendationService.getSimilar(slug, { limit: 10 })}
      />

      {/* Module 7 — recommendation carousels. Both are scoped to the
          current product's slug; they hydrate independently so a failure
          in one does not block the other. */}
      <RecommendationCarousel
        title="Similar Products"
        fetchFn={() => recommendationService.getSimilar(slug, { limit: 10 })}
      />
      <RecommendationCarousel
        title="Frequently Bought Together"
        fetchFn={() =>
          recommendationService.getFrequentlyBoughtTogether(slug, { limit: 10 })
        }
      />
    </div>
  );
};

export default ProductDetailPage;

// ---------------------------------------------------------------------------
// CompatibilityTab — Module 8 panel rendered when the user clicks the
// "Compatibility" tab on a product detail page.
//
// Shows:
//   - Whether this product's category maps to a PC Builder slot.
//   - A small grid of the key specs the compatibility engine cares about
//     for that slot (e.g. socket / TDP for CPUs, form factor / RAM
//     generation for motherboards).
//   - A primary "Add to my build" CTA wired through `usePCBuilder.setSlot`.
//   - A graceful note that the live compatibility rule engine depends
//     on `CompatibilityRule` rows being seeded (admin command
//     `seed_compatibility_rules`) and `Product.specs` being populated;
//     once both are in place the per-pair rule outcomes surface here.
//
// Kept inline rather than in its own file because it's a thin
// detail-page affordance — promoting it later is a one-line move if
// other surfaces (e.g. cart sidebar) want the same panel.
// ---------------------------------------------------------------------------
const KEY_SPECS_BY_SLOT = Object.freeze({
  CPU: ['socket', 'cores', 'threads', 'tdp_w', 'igpu', 'architecture'],
  MOBO: ['socket', 'form_factor', 'ram_type', 'max_ram_speed_mhz', 'max_ram_gb', 'chipset'],
  RAM_1: ['type', 'speed_mhz', 'capacity_gb', 'modules'],
  RAM_2: ['type', 'speed_mhz', 'capacity_gb', 'modules'],
  GPU: ['chipset', 'memory_gb', 'memory_type', 'length_mm', 'tdp_w', 'power_connectors'],
  PSU: ['wattage', 'efficiency_rating', 'modular', 'form_factor'],
  CASE: ['form_factors_supported', 'max_gpu_length_mm', 'max_cooler_height_mm'],
  COOLER: ['type', 'socket_support', 'height_mm', 'tdp_rating_w'],
  SSD_1: ['capacity_gb', 'interface', 'form_factor', 'read_mbps', 'write_mbps'],
  SSD_2: ['capacity_gb', 'interface', 'form_factor', 'read_mbps', 'write_mbps'],
  HDD: ['capacity_gb', 'rpm', 'cache_mb', 'interface', 'form_factor'],
});

const formatSpecKey = (key) =>
  key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

const CompatibilityTab = ({
  product,
  builderSlotDescriptor,
  builderSlotKey,
  showBuilderCta,
  onAddToBuild,
}) => {
  // Pull the spec keys we care about for this slot (if any). Spec values
  // can be strings, numbers, or booleans — render them as-is with a
  // humanised key.
  const specKeys = builderSlotKey ? KEY_SPECS_BY_SLOT[builderSlotKey] || [] : [];
  const specs = product?.specs || {};
  const specEntries = specKeys
    .map((k) => [k, specs[k]])
    .filter(([, v]) => v !== null && v !== undefined && v !== '');

  // Generic fallback — surface the first ~6 specs the vendor entered
  // when the category isn't a builder category. Still useful since the
  // Compatibility tab can hint at compatibility with adjacent components
  // even outside the strict PC-Builder flow.
  const fallbackEntries = specEntries.length === 0
    ? Object.entries(specs).slice(0, 6)
    : [];

  const entriesToRender = specEntries.length > 0 ? specEntries : fallbackEntries;

  return (
    <div className="space-y-4">
      {/* Slot badge + heading */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-accent-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent-700">
          <Cpu className="h-3 w-3" />
          {builderSlotDescriptor?.label || 'Compatibility'}
        </span>
        {showBuilderCta && (
          <button
            type="button"
            onClick={onAddToBuild}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-600"
          >
            <Wrench className="h-3.5 w-3.5" />
            Add to my build
          </button>
        )}
      </div>

      {/* Spec summary */}
      {entriesToRender.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-xs">
            <tbody className="divide-y divide-border">
              {entriesToRender.map(([key, value]) => (
                <tr key={key}>
                  <th className="w-1/3 bg-bg-muted px-3 py-2 text-left font-medium text-text-secondary">
                    {formatSpecKey(key)}
                  </th>
                  <td className="px-3 py-2 text-text-primary">
                    {typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border bg-bg-muted p-4 text-center text-xs text-text-secondary">
          No specifications have been published for this product yet.
        </p>
      )}

      {/* Honest note about the live engine state. Avoids the
          half-truth "will appear here once Module 8 ships" — Module 8
          IS shipped, the rule engine is just unseeded for fresh DBs. */}
      <p className="text-[11px] text-text-secondary">
        Live compatibility checks run against the seeded rule set (see
        the <code className="rounded bg-bg-muted px-1">seed_compatibility_rules</code>{' '}
        management command). Pairwise results (socket match, RAM
        generation, wattage headroom, …) appear here once your build has
        another component selected and both products have specs
        populated.
      </p>
    </div>
  );
};

// ---------------------------------------------------------------------------
// ProductDescriptionCard — renders the long `description` text that vendors
// enter when publishing a product, styled as a hero card that fills the
// empty space in the right column below the add-to-cart block.
//
// Backend exposes `description` on the ProductDetailSerializer (a `TextField`).
// This view splits on blank lines into paragraphs, falls back to a
// graceful empty state when the vendor has not filled it in yet, and
// hides itself entirely on a fresh product with no long description so
// the right column never looks broken.
// ---------------------------------------------------------------------------
const ProductDescriptionCard = ({ description }) => {
  const text = (description || '').trim();
  if (!text) return null;

  // Split on one-or-more blank lines into paragraphs; preserve any
  // single newlines as soft line breaks via `whitespace-pre-line`.
  const paragraphs = text.split(/\n\s*\n+/);

  return (
    <section
      aria-label="About this product"
      className="overflow-hidden rounded-md border border-border bg-surface"
    >
      <header className="flex items-center gap-1.5 border-b border-border px-3 py-1.5">
        <FileText className="h-3 w-3 text-accent-500" />
        <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
          About this product
        </p>
      </header>
      <div className="space-y-1.5 px-3 py-2 text-[11px] leading-snug text-text-secondary">
        {paragraphs.map((para, i) => (
          <p key={i} className="whitespace-pre-line">
            {para.trim()}
          </p>
        ))}
      </div>
    </section>
  );
};