// ComparePage — two to four products of one category side by side.
//
// The address says which ones, so a comparison can be shared:
//   /compare?ids=ryzen-5-7600,core-i5-14600k
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link2, Plus, Scale } from 'lucide-react';
import toast from 'react-hot-toast';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import CompareTable from '@components/products/CompareTable';
import { MAX_COMPARED, useCompareStore } from '@context/useCompareStore';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { productService } from '@services/productService';
import { copyText } from '@utils/copyText';

const BUTTON =
  'inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary hover:border-accent-500 hover:text-accent-600';

const ComparePage = () => {
  usePageTitle('Compare products · PCCraft');
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const picked = useCompareStore((s) => s.items);
  const replace = useCompareStore((s) => s.replace);
  const [onlyDifferences, setOnlyDifferences] = useState(false);

  const slugs = query.get('ids')?.split(',').filter(Boolean) ?? picked.map(({ slug }) => slug);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['comparison', slugs],
    queryFn: () => productService.compare(slugs, { suppressToast: true }),
    enabled: slugs.length > 1,
    placeholderData: keepPreviousData,
  });
  // `data` may still be the comparison from before a product was taken out.
  const products = (data?.products ?? []).filter(({ slug }) => slugs.includes(slug));
  const category = products[0]?.category;

  const remove = (slug) => {
    const rest = products.filter((product) => product.slug !== slug);
    replace(rest);
    navigate(paths.compare(rest.map((product) => product.slug)), { replace: true });
  };
  /** The shop shows the bar with these products, ready for another one. */
  const addAnother = () => {
    replace(products);
    navigate(`${paths.products()}?category=${category.slug}`);
  };
  const share = () =>
    copyText(`${window.location.origin}${paths.compare(slugs)}`).then(
      () => toast.success('Link copied'),
      () => toast.error('Could not copy the link'),
    );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">Compare products</h1>
        {slugs.length > 1 && data && (
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${BUTTON} cursor-pointer`}>
              <input
                type="checkbox"
                checked={onlyDifferences}
                onChange={(event) => setOnlyDifferences(event.target.checked)}
                className="h-4 w-4 accent-accent-500"
              />
              Only differences
            </label>
            <button type="button" onClick={share} className={BUTTON}>
              <Link2 className="h-4 w-4" aria-hidden="true" />
              Copy link
            </button>
            {products.length < MAX_COMPARED && (
              <button type="button" onClick={addAnother} className={BUTTON}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add a product
              </button>
            )}
          </div>
        )}
      </header>

      {slugs.length < 2 ? (
        <EmptyState
          icon={Scale}
          title={slugs.length === 1 ? 'Pick at least one more product' : 'Nothing to compare yet'}
          description={`Choose “Add to comparison” on up to ${MAX_COMPARED} products of the same category.`}
          actionLabel="Browse products"
          onAction={() =>
            navigate(
              picked[0]?.category.slug
                ? `${paths.products()}?category=${picked[0].category.slug}`
                : paths.products(),
            )
          }
        />
      ) : error ? (
        <ErrorState
          title="Could not compare these products"
          description={error.response?.data?.error?.message || 'Check your connection and try again.'}
          onRetry={refetch}
        />
      ) : isPending ? (
        <Skeleton className="h-[36rem] w-full" rounded="rounded-xl" />
      ) : (
        <CompareTable
          comparison={{ ...data, products }}
          onlyDifferences={onlyDifferences}
          onRemove={remove}
        />
      )}
    </div>
  );
};

export default ComparePage;
