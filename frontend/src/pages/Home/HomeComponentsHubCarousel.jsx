// HomeComponentsHubCarousel — the best-rated parts across all PC components.
import { Link } from 'react-router-dom';
import { ArrowRight, LayoutGrid } from 'lucide-react';

import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { paths } from '@routes/routePaths';
import { productService } from '@services/productService';

import { PC_PARTS } from './pcParts';

const category = PC_PARTS.map((part) => part.slug).join(',');

const fetchComponents = () =>
  productService.list({ category, ordering: '-avg_rating', page_size: 12 });

const HomeComponentsHubCarousel = () => (
  <RecommendationCarousel
    title="Top-rated components"
    fetchFn={fetchComponents}
    header={
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-900 text-white shadow-md shadow-primary-900/30">
            <LayoutGrid className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="font-heading text-xl font-bold text-text-primary sm:text-2xl">
            Top-rated components
          </h2>
        </div>
        <Link
          to={paths.categories()}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent-700 hover:text-accent-500"
        >
          All categories
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    }
  />
);

export default HomeComponentsHubCarousel;
