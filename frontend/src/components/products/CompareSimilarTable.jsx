// CompareSimilarTable — Newegg-style inline side-by-side comparison
// rendered on the product detail page itself.
//
// Pattern
// -------
// A row of N product cards (image + brand + name + rating + price +
// "Add to cart" button) sits directly above a vertically aligned
// spec table. The first column is the *currently-viewed* product, the
// remaining N-1 columns are the next-similar products from
// `recommendationService.getSimilar`. The table is built from the
// backend `/products/compare/?ids=...` payload so the column order
// and spec labels are authoritative (the server decides the canonical
// order for every category).
//
// Compared against a tray-style /compare page:
//   * No "add to tray" step — the user sees the comparison immediately
//     when they open any product page.
//   * The CTA on each card is "Add to cart" (not "Compare") — matches
//     Newegg's intent of turning a comparison into a conversion.
//   * Specs are kept to the common rows (price, rating, brand, etc.)
//     plus the union of spec_rows; field_groups grouping would add
//     tabs we don't need here.
import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShoppingCart, Star } from 'lucide-react';
import toast from 'react-hot-toast';

import { productService } from '@/services/productService';
import { useCartStore } from '@context/useCartStore';
import { cn } from '@utils/cn';

const PLACEHOLDER_IMG =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="%23e5e7eb"/></svg>';

// Backend `compare` endpoint caps total items at 4. So Newegg-style
// "1 current + 3 similar" = 4 columns total. (Matches Newegg's
// inline compare widget which tops out at 4 columns.)
const MAX_COLUMNS = 4;

/**
 * @param {Object} props
 * @param {Object} props.currentProduct  - The product currently being viewed (ProductDetailSerializer).
 * @param {Function} props.fetchSimilar  - () => Promise<{results: ProductListSerializer[]}>
 */
const CompareSimilarTable = ({ currentProduct, fetchSimilar }) => {
  // 1. Fetch the similar-products list. We only need the slugs for the
  //    compare call, but rendering needs the full ProductList shape
  //    (image, brand, name, price, rating).
  const {
    data: similarPayload,
    isLoading: similarLoading,
  } = useQuery({
    queryKey: ['compare-similar', currentProduct?.slug],
    queryFn: fetchSimilar,
    enabled: Boolean(currentProduct?.slug),
    staleTime: 60_000,
  });

  const similarProducts = useMemo(
    () => (similarPayload?.results || []).slice(0, MAX_COLUMNS - 1),
    [similarPayload],
  );

  // Build the column list: current product first, then similar. Each
  // entry is the slim shape we hand to the compare endpoint, plus the
  // display fields we render in the card row.
  const columns = useMemo(() => {
    if (!currentProduct) return [];
    const head = {
      id: currentProduct.id,
      slug: currentProduct.slug,
      name: currentProduct.name,
      brand: currentProduct.brand?.name,
      brand_slug: currentProduct.brand?.slug,
      primary_image: currentProduct.primary_image || currentProduct.primary_image_url,
      average_rating: currentProduct.average_rating,
      review_count: currentProduct.review_count,
      base_price: currentProduct.base_price,
      effective_price: currentProduct.effective_price,
      discount_percent: currentProduct.discount_percent,
      discounted_price: currentProduct.discounted_price,
      stock_status: currentProduct.stock_status,
      stock_quantity: currentProduct.stock_quantity,
      is_current: true,
    };
    return [head, ...similarProducts.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      brand: p.brand?.name,
      brand_slug: p.brand?.slug,
      primary_image: p.primary_image || p.primary_image_url,
      average_rating: p.average_rating,
      review_count: p.review_count,
      base_price: p.base_price,
      effective_price: p.effective_price,
      discount_percent: p.discount_percent,
      discounted_price: p.discounted_price,
      stock_status: p.stock_status,
      stock_quantity: p.stock_quantity,
      is_current: false,
    }))];
  }, [currentProduct, similarProducts]);

  const slugsString = columns.map((c) => c.slug).filter(Boolean).join(',');

  // 2. Fetch the comparison payload from the backend. The endpoint
  //    enforces 2-4 items + same-category, so we degrade gracefully
  //    when the current product doesn't share a category with any of
  //    the similar items (the table simply won't render).
  const {
    data: comparePayload,
    isError: compareError,
  } = useQuery({
    queryKey: ['compare-similar-payload', slugsString],
    queryFn: () => productService.compare(slugsString),
    enabled: columns.length >= 2 && Boolean(slugsString),
    staleTime: 60_000,
    retry: 0,
  });

  useEffect(() => {
    if (compareError) {
      // Don't toast loudly — the comparison table is a nice-to-have
      // surface and silently dropping it keeps the page calm.
      // (Errors are still visible to the React Query devtools.)
    }
  }, [compareError]);

  // ----- derive from compare payload (must run before any early return) -----
  const backendProducts = comparePayload?.products || [];
  const productBySlug = useMemo(
    () => Object.fromEntries(columns.map((c) => [c.slug, c])),
    [columns],
  );
  const specRows = comparePayload?.spec_rows || [];
  const commonRows = comparePayload?.common_rows || [];

  // Highlight the cheapest price across the compared set.
  const cheapestSlug = useMemo(() => {
    let best = null;
    let bestPrice = Infinity;
    for (const p of backendProducts) {
      const v = Number(p.effective_price);
      if (Number.isFinite(v) && v > 0 && v < bestPrice) {
        bestPrice = v;
        best = p.slug;
      }
    }
    return best;
  }, [backendProducts]);

  // No data yet, or compare endpoint refused this set. Skip rendering
  // rather than show a half-broken table.
  if (!currentProduct || columns.length < 2) return null;
  if (!backendProducts.length) return null;

  return (
    <section className="mx-auto mt-6 max-w-7xl px-3 sm:px-5 lg:px-6">
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        {/* Header bar — title + "Compare similar products" CTA.
            Kept slim so it reads as a section label, not a feature. */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-muted px-3 py-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-primary">
            Compare With Similar Products
          </h2>
          <Link
            to="/compare"
            className="text-[11px] font-semibold text-accent-600 hover:text-accent-500 hover:underline"
          >
            Compare similar products →
          </Link>
        </header>

        {/* Product card row — one column per compared product.
            All cards share the same image box (aspect-square) and reserve
            space for the "Currently Viewing" pill so columns line up
            regardless of which one is the current product. */}
        <div
          className="grid border-b border-border"
          style={{ gridTemplateColumns: `repeat(${backendProducts.length}, minmax(0, 1fr))` }}
        >
          {backendProducts.map((p) => {
            const col = productBySlug[p.slug];
            if (!col) return null;
            return (
              <div
                key={p.slug}
                className="flex flex-col items-center gap-1.5 border-r border-border p-3 text-center last:border-r-0"
              >
                {/* Reserved slot for the "Currently Viewing" pill so
                    every card starts at the same vertical offset. */}
                {col.is_current ? (
                  <span className="rounded-full bg-accent-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-700">
                    Currently Viewing
                  </span>
                ) : (
                  <span className="py-0.5 text-[10px]">&nbsp;</span>
                )}

                {/* Image box: fixed square with object-contain so wide
                    product shots don't push the rest of the card down. */}
                <Link
                  to={`/products/${col.slug}`}
                  className="block aspect-square w-full overflow-hidden rounded-lg bg-bg-muted"
                >
                  <img
                    src={col.primary_image || PLACEHOLDER_IMG}
                    alt={col.name}
                    className="h-full w-full object-contain p-2"
                    loading="lazy"
                  />
                </Link>

                {col.brand && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-text-secondary">
                    {col.brand}
                  </span>
                )}
                <Link
                  to={`/products/${col.slug}`}
                  className="line-clamp-2 h-8 text-xs font-semibold leading-tight text-text-primary hover:text-accent-500"
                  title={col.name}
                >
                  {col.name}
                </Link>
                <RatingInline
                  rating={col.average_rating}
                  count={col.review_count}
                />
                <ComparePriceCell
                  product={p}
                  local={col}
                  isBestPrice={cheapestSlug === p.slug}
                />
                <AddToCartButton product={col} />
              </div>
            );
          })}
        </div>

        {/* Spec table — common rows + spec rows stacked, one column per
            product. Uses the same row-label / cell alignment as the
            card row above so the eye can trace a column straight down. */}
        {commonRows.length > 0 && (
          <SpecSection title="Overview" rows={commonRows} columns={columns} backendProducts={backendProducts} cheapestSlug={cheapestSlug} />
        )}
        {specRows.length > 0 && (
          <SpecSection title="Specifications" rows={specRows} columns={columns} backendProducts={backendProducts} cheapestSlug={cheapestSlug} />
        )}

        {similarLoading && (
          <div className="px-4 py-3 text-xs text-text-secondary">
            Loading similar products…
          </div>
        )}
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------
// SpecSection — aligned-row table for one logical group (Overview /
// Specifications). The label column sits on the left; the remaining
// columns are one per compared product, in the same order as the
// product-card row above.
// ---------------------------------------------------------------------
const SpecSection = ({ title, rows, columns, backendProducts, cheapestSlug }) => {
  if (!rows.length) return null;
  return (
    <div>
      <div className="border-t border-border bg-bg-muted px-3 py-1.5">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
          {title}
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table
          className="w-full border-collapse text-xs"
          style={{ tableLayout: 'fixed' }}
        >
          <colgroup>
            <col style={{ width: '7rem' }} />
            {backendProducts.map((p) => (
              <col key={p.slug} />
            ))}
          </colgroup>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.key} className="align-top">
                <th className="bg-bg-muted px-2 py-1.5 text-left text-[10px] font-medium uppercase tracking-wider text-text-secondary">
                  {row.label}
                </th>
                {backendProducts.map((p) => {
                  const value = row.values?.[p.slug];
                  const isPrice = row.key === 'price';
                  const isBest = isPrice && cheapestSlug === p.slug;
                  return (
                    <td
                      key={p.slug}
                      className={cn(
                        'px-2 py-1.5 text-[11px] text-text-primary',
                        isBest && 'font-semibold text-emerald-700',
                      )}
                    >
                      <RenderCell row={row} product={p} value={value} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------
// RenderCell — pick the right presentation for a spec value. Falls
// back to em-dash for missing values so columns align visually.
// ---------------------------------------------------------------------
const RenderCell = ({ row, product, value }) => {
  if (row.key === 'price') {
    return (
      <span className="font-semibold">
        ${Number(product.effective_price || 0).toFixed(2)}
      </span>
    );
  }
  if (row.key === 'rating') {
    return (
      <span className="inline-flex items-center gap-1">
        <Star className="h-3 w-3 fill-warning stroke-warning" />
        <span>{Number(product.average_rating || 0).toFixed(1)}</span>
        <span className="text-text-secondary">
          ({Number(product.review_count || 0).toLocaleString()})
        </span>
      </span>
    );
  }
  if (value == null || value === '') return <span className="text-text-secondary">—</span>;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.join(', ') : <span className="text-text-secondary">—</span>;
  return String(value);
};

// ---------------------------------------------------------------------
// RatingInline — star + numeric + review count, single line.
// ---------------------------------------------------------------------
const RatingInline = ({ rating = 0, count = 0 }) => {
  const filled = Math.round(Number(rating) || 0);
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-text-secondary">
      <span className="inline-flex">
        {[0, 1, 2, 3, 4].map((i) => (
          <Star
            key={i}
            className={cn(
              'h-3 w-3',
              i < filled ? 'fill-warning stroke-warning' : 'stroke-text-secondary',
            )}
          />
        ))}
      </span>
      <span className="font-medium text-text-primary">
        {Number(rating || 0).toFixed(1)}
      </span>
      <span>({Number(count || 0).toLocaleString()})</span>
    </span>
  );
};

// ---------------------------------------------------------------------
// ComparePriceCell — base + discounted price, with the "best price"
// badge when this product is the cheapest in the compared set.
// ---------------------------------------------------------------------
const ComparePriceCell = ({ product, local, isBestPrice }) => {
  const price = Number(product.effective_price || 0);
  const base = Number(product.base_price || 0);
  const discounted = Number(product.discounted_price || 0);
  const hasDiscount = discounted > 0 && discounted < base;
  return (
    <div className="flex flex-col items-center gap-0.5">
      <span className="text-base font-bold text-text-primary">
        ${price.toFixed(2)}
      </span>
      {hasDiscount && (
        <span className="text-[11px] text-text-secondary line-through">
          ${base.toFixed(2)}
        </span>
      )}
      {isBestPrice && (
        <span className="mt-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700">
          Best price
        </span>
      )}
      {!local && (
        <span className="text-[10px] uppercase tracking-wide text-text-secondary">
          {product.sold_by || 'PCCraft'}
        </span>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------
// AddToCartButton — single-product add-to-cart. Disabled when the
// product is out of stock. Wired to the same cart store the rest of
// the detail page uses.
// ---------------------------------------------------------------------
const AddToCartButton = ({ product }) => {
  const addItem = useCartStore((s) => s.addItem);
  const outOfStock =
    product.stock_status === 'OUT_OF_STOCK' || Number(product.stock_quantity || 0) <= 0;

  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (outOfStock) return;
    addItem({ product_id: product.id, quantity: 1 })
      .then(() => toast.success(`${product.name} added to cart`))
      .catch((err) =>
        toast.error(
          err?.response?.data?.error?.message ||
            'Could not add to cart. Please try again.',
        ),
      );
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={outOfStock}
      className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-accent-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <ShoppingCart className="h-3 w-3" />
      {outOfStock ? 'Out of stock' : 'Add to cart'}
    </button>
  );
};

export default CompareSimilarTable;