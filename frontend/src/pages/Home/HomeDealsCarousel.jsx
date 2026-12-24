// HomeDealsCarousel — products on sale, biggest discount first. The whole
// section stays away while nothing is on sale.
import { Link } from 'react-router-dom';
import { ArrowRight, Flame } from 'lucide-react';

import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { paths } from '@routes/routePaths';
import { productService } from '@services/productService';

const fetchDeals = () =>
  productService.list({ on_sale: true, ordering: '-discount_percent', page_size: 12 });

const HomeDealsCarousel = () => (
  <RecommendationCarousel
    title="Today’s best deals"
    fetchFn={fetchDeals}
    header={
      <div className="mb-4 flex items-center justify-between gap-4 rounded-2xl border border-danger/20 bg-gradient-to-r from-danger/10 via-danger/5 to-transparent px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-danger text-white shadow-md shadow-danger/30">
            <Flame className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="font-heading text-xl font-bold text-text-primary sm:text-2xl">
            Today’s best deals
          </h2>
        </div>
        <Link
          to={`${paths.products()}?on_sale=true`}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-danger-700 hover:underline"
        >
          See all
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    }
  />
);

export default HomeDealsCarousel;
