// CompareTray — the products picked to compare, at the bottom of the screen
// while somebody looks for more. Put it last on a page: it sticks to the
// bottom and never covers what comes after.
import { Link } from 'react-router-dom';
import { Scale, X } from 'lucide-react';

import ProductImage from '@components/products/ProductImage';
import { MAX_COMPARED, useCompareStore } from '@context/useCompareStore';
import { paths } from '@routes/routePaths';

const CompareTray = () => {
  const items = useCompareStore((s) => s.items);
  const toggle = useCompareStore((s) => s.toggle);
  const clear = useCompareStore((s) => s.clear);
  if (items.length === 0) return null;

  return (
    <section
      aria-label="Products to compare"
      className="sticky bottom-3 z-30 mx-auto mt-6 flex w-full max-w-3xl items-center gap-3 rounded-xl border border-border bg-surface p-2.5 shadow-elev-lg sm:p-3"
    >
      <ul className="flex min-w-0 flex-1 gap-2">
        {items.map((item) => (
          <li key={item.id} className="relative shrink-0">
            <Link
              to={paths.productDetail(item.slug)}
              title={item.name}
              aria-label={item.name}
              className="block h-12 w-12 overflow-hidden rounded-lg border border-border bg-bg-muted sm:h-14 sm:w-14"
            >
              <ProductImage src={item.primary_image} category={item.category} />
            </Link>
            <button
              type="button"
              onClick={() => toggle(item)}
              aria-label={`Remove ${item.name} from the comparison`}
              className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-primary-900 text-white hover:bg-danger-700"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </li>
        ))}
        {Array.from({ length: MAX_COMPARED - items.length }, (_, i) => (
          <li
            key={i}
            aria-hidden="true"
            className="hidden h-14 w-14 shrink-0 rounded-lg border border-dashed border-surface-300 md:block"
          />
        ))}
      </ul>
      <button
        type="button"
        onClick={clear}
        className="text-xs font-medium text-text-secondary underline underline-offset-2 hover:text-danger-700"
      >
        Clear
      </button>
      {items.length > 1 ? (
        <Link
          to={paths.compare(items.map((item) => item.slug))}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-accent-500 px-3 py-2.5 text-sm font-semibold text-white hover:bg-accent-600 sm:px-4"
        >
          <Scale className="h-4 w-4" aria-hidden="true" />
          Compare {items.length}
        </Link>
      ) : (
        <p className="max-w-36 text-xs text-text-secondary">Add another one to compare</p>
      )}
    </section>
  );
};

export default CompareTray;
