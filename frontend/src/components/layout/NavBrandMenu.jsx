// NavBrandMenu — the first brands that have products, as a menu under the navbar.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

import BrandLogo from '@components/common/BrandLogo';
import { brandService } from '@services/brandService';
import { paths } from '@routes/routePaths';

const MAX_TILES = 12;

const NavBrandMenu = ({ onClose }) => {
  const { data: brands = [], isPending, isError } = useQuery({
    queryKey: ['brands-list'],
    queryFn: () => brandService.list(),
  });
  const tiles = brands.filter((brand) => brand.product_count > 0).slice(0, MAX_TILES);

  return (
    <div
      role="menu"
      aria-label="Browse brands"
      className="absolute left-0 top-full z-50 mt-3 w-[min(560px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-surface-300 bg-surface-50 shadow-2xl shadow-primary-900/20 ring-1 ring-primary-900/5"
    >
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-primary-900 via-primary-800 to-primary-700 px-5 py-3.5 text-text-inverse">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent-300">
            Brands
          </p>
          <p className="mt-0.5 text-sm font-medium text-text-inverse/80">
            Shop your favourite manufacturers in one place.
          </p>
        </div>
        <Link
          to={paths.brands()}
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-md bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-600"
        >
          All brands
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-2 p-4">
        {isPending &&
          Array.from({ length: 8 }).map((_, i) => (
            <div
              key={`skel-${i}`}
              className="h-16 animate-pulse rounded-lg bg-surface-100"
            />
          ))}

        {!isPending && tiles.length === 0 && (
          <p className="col-span-full px-3 py-6 text-center text-sm text-text-secondary">
            {isError ? 'Could not load the brands.' : 'No brands yet.'}
          </p>
        )}

        {!isPending &&
          tiles.map((b) => (
            <Link
              key={b.id ?? b.slug}
              to={`/products?brand=${b.slug}`}
              onClick={onClose}
              className="group flex h-16 items-center gap-3 rounded-lg border border-surface-200 bg-surface-50 px-3 text-sm font-semibold text-text-primary transition hover:border-accent-400 hover:bg-surface-100"
            >
              <BrandLogo brand={b} className="h-8 w-8 shrink-0" />
              <span className="line-clamp-2 leading-tight">{b.name}</span>
            </Link>
          ))}
      </div>
    </div>
  );
};

export default NavBrandMenu;
