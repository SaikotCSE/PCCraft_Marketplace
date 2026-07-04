// HomeComponentsHubCarousel — Newegg-style "PC Components Hub" rail.
//
// Newegg places this immediately after "Today's Best Deals" and before
// the category-specific rails. It's a curated mix of CPU / GPU / RAM
// / motherboard / storage / PSU / case / cooler products to give
// builders a single starting point across every PC part.
//
// We piggy-back on productService.list with multiple category
// slugs, and on cold-start fall back to global trending so the rail
// is never empty. Sorting by -avg_rating puts the best-rated parts
// first, matching Newegg's "Top Sellers" rail ordering.
import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid, ArrowRight } from 'lucide-react';

import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { productService } from '@services/productService';
import { recommendationService } from '@services/recommendationService';
import { paths } from '@routes/routePaths';

const COMPONENT_CATEGORIES = [
  'cpu',
  'gpu',
  'ram',
  'motherboard',
  'storage',
  'psu',
  'pc-case',
  'cpu-cooler',
];

const HomeComponentsHubCarousel = () => {
  const fetchComponents = useCallback(async () => {
    // Try category__slug__in first (DRF standard filter shape) so the
    // backend can use its indexed category lookup. If the filter is
    // unsupported, fall back to global trending.
    try {
      const data = await productService.list({
        category__slug__in: COMPONENT_CATEGORIES.join(','),
        ordering: '-avg_rating',
        page_size: 12,
      });
      const list = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
          ? data
          : [];
      if (list.length > 0) return list;
    } catch {
      /* fall through to trending */
    }
    return recommendationService.getTrending({ limit: 12 });
  }, []);

  return (
    <section
      className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8"
      aria-labelledby="home-components-heading"
    >
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-primary-900 text-white shadow-md shadow-primary-900/30">
            <LayoutGrid className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-text-secondary">
              PC Components Hub
            </p>
            <h2
              id="home-components-heading"
              className="font-heading text-xl font-bold text-text-primary sm:text-2xl"
            >
              Top-rated components
            </h2>
          </div>
        </div>
        <Link
          to={paths.products() + '?category__in=cpu,gpu,ram,motherboard,storage,psu,pc-case,cpu-cooler'}
          className="hidden items-center gap-1 text-sm font-medium text-accent-700 hover:text-accent-500 sm:inline-flex"
        >
          All components
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <RecommendationCarousel
        title=""
        fetchFn={fetchComponents}
        emptyMessage="No components to show yet."
      />
    </section>
  );
};

export default HomeComponentsHubCarousel;