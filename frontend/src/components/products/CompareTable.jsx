// CompareTable — products side by side, one spec per row.
//
// `comparison` is the answer of `GET /products/compare/`: the server decides
// the rows and their order, and refuses products of different categories.
import { Link } from 'react-router-dom';
import { Star, X } from 'lucide-react';

import { humanise } from '@components/common/StatusBadge';
import PriceDisplay from '@components/products/PriceDisplay';
import { AddToCartButton } from '@components/products/ProductBits';
import ProductImage from '@components/products/ProductImage';
import { useProductActions } from '@hooks/useProductActions';
import { cn } from '@utils/cn';
import { showSpec } from '@utils/shopFilters';

// Shown above the table already, or the same for every product in it.
const HIDDEN_ROWS = new Set(['price', 'base_price', 'discount', 'category', 'sku']);

const LABEL_CELL =
  'sticky left-0 z-10 bg-bg-muted px-3 py-2.5 text-left text-xs font-medium text-text-secondary sm:px-4';

const isEmpty = (value) =>
  value === null || value === undefined || value === '' || value.length === 0;

/**
 * @param {object} props
 * @param {object} props.comparison
 * @param {string} [props.currentSlug]  the product whose page this is on
 * @param {boolean} [props.onlyDifferences]
 * @param {(slug: string) => void} [props.onRemove]
 */
const CompareTable = ({ comparison, currentSlug, onlyDifferences, onRemove }) => {
  const { products, common_rows, spec_rows } = comparison;
  const cheapest = Math.min(...products.map((product) => Number(product.effective_price)));
  // The category's own labels name the unit, e.g. "Capacity (GB)".
  const labels = Object.fromEntries(
    (products[0].category?.spec_template ?? []).map(({ key, label }) => [key, label]),
  );
  const differs = ({ values }) =>
    new Set(products.map(({ slug }) => JSON.stringify(values[slug] ?? null))).size > 1;
  const isShown = (row) =>
    !HIDDEN_ROWS.has(row.key) &&
    products.some(({ slug }) => !isEmpty(row.values[slug])) &&
    (!onlyDifferences || differs(row));
  const groups = [
    { title: 'Overview', rows: common_rows.filter(isShown) },
    { title: 'Specifications', rows: spec_rows.filter(isShown) },
  ].filter(({ rows }) => rows.length > 0);

  return (
    <div
      className="overflow-x-auto rounded-xl border border-border bg-surface"
      role="group"
      aria-label="Comparison table, scrolls sideways on small screens"
      tabIndex={0}
    >
      <table
        className={cn(
          'w-full table-fixed text-sm',
          products.length > 2 ? 'min-w-[42rem]' : 'min-w-[26rem]',
        )}
      >
        <colgroup>
          <col className="w-28 sm:w-40" />
          {products.map(({ slug }) => (
            <col key={slug} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <td className={LABEL_CELL} />
            {products.map((product) => (
              <th
                key={product.slug}
                scope="col"
                className={cn(
                  'relative border-l border-border p-3 text-left align-top font-normal sm:p-4',
                  product.slug === currentSlug && 'bg-accent-50/60',
                )}
              >
                <ProductHeading
                  product={product}
                  note={product.slug === currentSlug && 'This product'}
                  isCheapest={Number(product.effective_price) === cheapest}
                />
                {onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(product.slug)}
                    aria-label={`Remove ${product.name} from the comparison`}
                    className="absolute right-2 top-2 rounded-full border border-border bg-surface p-1.5 text-text-secondary shadow-sm hover:border-danger hover:text-danger-700"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map(({ title, rows }) => (
          <tbody key={title} className="divide-y divide-border border-t border-border">
            <tr>
              <th
                scope="rowgroup"
                colSpan={products.length + 1}
                className="bg-bg-muted px-3 py-2 text-left sm:px-4"
              >
                <span className="sticky left-3 text-xs font-bold uppercase tracking-wider text-text-primary sm:left-4">
                  {title}
                </span>
              </th>
            </tr>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className={LABEL_CELL}>
                  {labels[row.key] ?? row.label}
                </th>
                {products.map(({ slug }) => (
                  <td
                    key={slug}
                    className={cn(
                      'break-words border-l border-border px-3 py-2.5 text-text-primary sm:px-4',
                      slug === currentSlug && 'bg-accent-50/60',
                    )}
                  >
                    <Value row={row} value={row.values[slug]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
};

const ProductHeading = ({ product, note, isCheapest }) => {
  const { adding, addToCart } = useProductActions(product);
  return (
    <div className="flex flex-col">
      <Link
        to={`/products/${product.slug}`}
        aria-hidden="true"
        tabIndex={-1}
        className="block aspect-[4/3] overflow-hidden rounded-lg"
      >
        <ProductImage
          src={product.primary_image}
          category={product.category}
          className="h-full w-full object-contain"
        />
      </Link>
      <p className="mt-3 min-h-4 text-xs font-semibold text-accent-700">{note}</p>
      <Link
        to={`/products/${product.slug}`}
        className="mt-0.5 line-clamp-2 min-h-10 font-semibold text-text-primary hover:text-accent-600"
      >
        {product.name}
      </Link>
      <PriceDisplay product={product} size="sm" className="mt-2" />
      <p className="h-5 text-xs font-semibold text-success-700">{isCheapest && 'Lowest price'}</p>
      <AddToCartButton product={product} adding={adding} onClick={addToCart} className="mt-2" />
    </div>
  );
};

const Value = ({ row, value }) => {
  if (isEmpty(value)) {
    return (
      <span className="text-text-secondary">{row.key === 'rating' ? 'No reviews yet' : '—'}</span>
    );
  }
  if (row.key === 'rating') {
    return (
      <span className="inline-flex items-center gap-1">
        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
        {value}
      </span>
    );
  }
  if (row.key === 'stock') return humanise(value);
  return showSpec(value);
};

export default CompareTable;
