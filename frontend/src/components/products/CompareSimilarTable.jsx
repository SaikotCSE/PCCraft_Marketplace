// CompareSimilarTable — the product of the page next to up to three similar
// ones. Leaves itself out when there is nothing to compare with.
import { useQuery } from '@tanstack/react-query';

import CompareTable from '@components/products/CompareTable';
import { MAX_COMPARED } from '@context/useCompareStore';
import { productService } from '@services/productService';

/**
 * @param {Object} props
 * @param {Object} props.currentProduct  the product of the page
 * @param {Function} props.fetchSimilar  () => Promise<{ results: Product[] }>
 */
const CompareSimilarTable = ({ currentProduct, fetchSimilar }) => {
  const { data: comparison } = useQuery({
    queryKey: ['compare-similar', currentProduct.slug],
    queryFn: async () => {
      const { results } = await fetchSimilar();
      if (results.length === 0) return null;
      return productService.compare(
        [currentProduct, ...results].slice(0, MAX_COMPARED).map(({ slug }) => slug),
        { suppressToast: true },
      );
    },
    staleTime: 60_000,
    retry: 0,
  });

  if (!comparison) return null;
  return (
    <section className="mt-12" aria-labelledby="compare-heading">
      <h2
        id="compare-heading"
        className="mb-4 font-heading text-xl font-bold text-text-primary sm:text-2xl"
      >
        Compare with similar products
      </h2>
      <CompareTable comparison={comparison} currentSlug={currentProduct.slug} />
    </section>
  );
};

export default CompareSimilarTable;
