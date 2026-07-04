// HomeDealsCarousel — Newegg-style "Today's Best Deals" rail.
//
// Mirrors the red "Shell Shocker" branding Newegg uses: a coloured
// eyebrow chip next to the title and a "See all deals" link on the
// right. The title block lives OUTSIDE the carousel's padding box so
// we render it as its own section, then mount a bare RecommendationCarousel
// (the carousel already provides its own max-w-7xl px wrapper).
//
// Fetches the on-sale catalogue (products whose discount window is
// active) using productService.list. Falls back to the global
// trending feed if no deals are configured server-side.
import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Flame, ArrowRight } from 'lucide-react';

import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { productService } from '@services/productService';
import { recommendationService } from '@services/recommendationService';
import { paths } from '@routes/routePaths';

const HomeDealsCarousel = () => {
  // Fetch discounted products first; if the API returns none, fall
  // back to global trending so the rail still appears on cold start.
  const fetchDeals = useCallback(async () => {
    try {
      const data = await productService.list({
        on_sale: true,
        ordering: '-discount_percent',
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
      aria-labelledby="home-deals-heading"
    >
      {/* Newegg-style title block — coloured eyebrow chip + link */}
      <div className="mb-4 flex items-end justify-between gap-4 rounded-2xl border border-danger/20 bg-gradient-to-r from-danger/10 via-danger/5 to-transparent px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-danger text-white shadow-md shadow-danger/30">
            <Flame className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-danger">
              Shell Shocker
            </p>
            <h2
              id="home-deals-heading"
              className="font-heading text-xl font-bold text-text-primary sm:text-2xl"
            >
              Today’s Best Deals
            </h2>
          </div>
        </div>
        <Link
          to={paths.products() + '?on_sale=true'}
          className="hidden items-center gap-1 text-sm font-semibold text-danger hover:text-danger/80 sm:inline-flex"
        >
          See all deals
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* Reuse the existing carousel so behaviour stays identical. */}
      <RecommendationCarousel
        title=""
        fetchFn={fetchDeals}
        emptyMessage="No active deals right now — check back soon."
      />
    </section>
  );
};

export default HomeDealsCarousel;