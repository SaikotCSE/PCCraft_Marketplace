// HomeBrandStrip — logos of the first brands, each leading to its products.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

import BrandLogo from '@components/common/BrandLogo';
import Skeleton from '@components/common/Skeleton';
import { useIntersectionObserver } from '@hooks/useIntersectionObserver';
import { paths } from '@routes/routePaths';
import { brandService } from '@services/brandService';

const GRID = 'grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8';

const HomeBrandStrip = () => {
  const { ref, isIntersecting } = useIntersectionObserver({ rootMargin: '200px' });
  const { data: brands, isError } = useQuery({
    queryKey: ['brands-list'],
    queryFn: () => brandService.list(),
    enabled: isIntersecting,
  });
  // A brand without products would only lead to an empty page.
  const shown = brands?.filter((brand) => brand.product_count > 0).slice(0, 16);
  if (isError || shown?.length === 0) return null;

  return (
    <section
      ref={ref}
      className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
      aria-labelledby="home-brands-heading"
    >
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h2
            id="home-brands-heading"
            className="font-heading text-2xl font-bold text-text-primary sm:text-3xl"
          >
            Shop by brand
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            From household names to boutique builders.
          </p>
        </div>
        <Link
          to={paths.brands()}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent-700 hover:text-accent-500"
        >
          All brands
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {shown ? (
        <ul className={GRID}>
          {shown.map((brand) => (
            <li key={brand.id}>
              <Link
                to={`${paths.products()}?brand=${brand.slug}`}
                className="group flex h-24 flex-col items-center justify-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 px-2 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-400 hover:shadow-md"
              >
                <BrandLogo brand={brand} className="h-10 w-10" />
                <span className="w-full truncate text-center text-xs font-medium text-text-secondary">
                  {brand.name}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className={GRID}>
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" rounded="rounded-xl" />
          ))}
        </div>
      )}
    </section>
  );
};

export default HomeBrandStrip;
