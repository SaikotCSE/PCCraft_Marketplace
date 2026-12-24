// BrandsPage — the brands in alphabetical order, with a search and, once
// there are many, a letter index.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';

import { brandService } from '@/services/brandService';
import Skeleton from '@/components/common/Skeleton';
import BrandLogo from '@/components/common/BrandLogo';
import EmptyState from '@/components/common/EmptyState';
import PageMeta from '@components/common/PageMeta';
import ErrorState from '@/components/common/ErrorState';
import { paths } from '@/routes/routePaths';
import { cn } from '@/utils/cn';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const letterKey = (name = '') => {
  const ch = (name[0] || '').toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
};

const NO_BRANDS = [];

// Fewer brands than this fit in one grid; more are split up by letter.
const SPLIT_FROM = 30;

const GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5';

const BrandsPage = () => {
  const {
    data: brands = NO_BRANDS,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['brands-list'],
    queryFn: () => brandService.list(),
  });

  const [query, setQuery] = useState('');
  // Brands without products lead to an empty list, so they wait for a click.
  const [showEmpty, setShowEmpty] = useState(false);
  const emptyCount = brands.filter((b) => !b.product_count).length;
  const hidesEmpty = !showEmpty && !query.trim() && emptyCount < brands.length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return brands
      .filter((b) => b.name.toLowerCase().includes(q) && (b.product_count > 0 || !hidesEmpty))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [brands, query, hidesEmpty]);

  const groups = useMemo(() => {
    const map = new Map();
    filtered.forEach((b) => {
      const key = letterKey(b.name);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(b);
    });
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === '#') return 1;
      if (b === '#') return -1;
      return a.localeCompare(b);
    });
  }, [filtered]);

  const availableLetters = useMemo(
    () => new Set(groups.map(([letter]) => letter)),
    [groups],
  );

  const totalProducts = useMemo(
    () => brands.reduce((sum, b) => sum + (b.product_count || 0), 0),
    [brands],
  );

  // The letter whose section is near the top of the screen, if any.
  const [activeLetter, setActiveLetter] = useState(null);
  const sectionRefs = useRef({});

  useEffect(() => {
    const refs = Object.values(sectionRefs.current).filter(Boolean);
    if (refs.length === 0) return undefined;

    // Use the top portion of the viewport (just under the sticky
    // header) so the active letter flips as the user scrolls past
    // a section header rather than when the last row enters.
    const visible = new Set();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(({ target, isIntersecting }) =>
          isIntersecting ? visible.add(target.id) : visible.delete(target.id),
        );
        const first = refs.find((el) => visible.has(el.id));
        setActiveLetter(first ? first.id.replace('letter-', '') : null);
      },
      {
        // Treat anything in the top 30% of the viewport as "active".
        rootMargin: '-30% 0px -65% 0px',
        threshold: 0,
      },
    );

    refs.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [groups]);

  const renderAZBar = () => {
    if (filtered.length < SPLIT_FROM) return null;
    return (
      <nav
        aria-label="Jump to letter"
        className="mb-4 flex flex-wrap gap-1 rounded-lg border border-border bg-surface p-2"
      >
        {ALPHABET.map((letter) => {
          const enabled = availableLetters.has(letter);
          const active = enabled && activeLetter === letter;
          return (
            <a
              key={letter}
              href={enabled ? `#letter-${letter}` : undefined}
              aria-disabled={!enabled}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'grid h-7 w-7 place-items-center rounded-md text-xs transition',
                active &&
                  'bg-accent-500 font-bold text-white shadow-sm shadow-accent-500/30 ring-2 ring-accent-500/30',
                !active && enabled && 'font-semibold text-text-primary hover:bg-accent-500 hover:text-white',
                !enabled && 'cursor-default font-medium text-text-secondary/40',
              )}
            >
              {letter}
            </a>
          );
        })}
        {availableLetters.has('#') && (
          <a
            href="#letter-#"
            className={cn(
              'grid h-7 w-7 place-items-center rounded-md text-xs font-semibold text-text-primary transition hover:bg-accent-500 hover:text-white',
              activeLetter === '#' && 'bg-accent-500 text-white shadow-sm shadow-accent-500/30',
            )}
          >
            #
          </a>
        )}
      </nav>
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageMeta
        title="Brands"
        description="Every maker of PC parts, laptops and accessories on PCCraft Marketplace."
        path={paths.brands()}
      />
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Brand directory
          </p>
          <h1 className="mt-1 font-heading text-3xl font-bold text-text-primary sm:text-4xl">
            Brands
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-text-secondary sm:text-base">
            Pick a brand to see its products.
          </p>
        </div>

        {!isLoading && !isError && brands.length > 0 && (
          <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-xs uppercase tracking-wide text-text-secondary">
                Brands
              </dt>
              <dd className="font-heading text-xl font-bold text-text-primary">
                {(brands.length - emptyCount).toLocaleString()}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-xs uppercase tracking-wide text-text-secondary">
                Products
              </dt>
              <dd className="font-heading text-xl font-bold text-text-primary">
                {totalProducts.toLocaleString()}
              </dd>
            </div>
          </dl>
        )}
      </header>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form
          role="search"
          aria-label="Brands"
          onSubmit={(e) => e.preventDefault()}
          className="flex w-full items-center gap-2 rounded-md border border-primary-900/10 bg-surface-50 pl-3 pr-1 text-text-primary focus-within:border-accent-400 sm:max-w-md"
          style={{ height: '2.5rem' }}
        >
          <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search brands…"
            aria-label="Search brands"
            className="h-full w-full bg-transparent text-sm text-text-primary placeholder:text-text-secondary focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="grid h-7 w-7 place-items-center rounded text-text-secondary hover:bg-surface-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        {!isLoading && !isError && (
          <p className="text-xs text-text-secondary">
            Showing {filtered.length}
            {query.trim() && <> of {brands.length}</>} brand{filtered.length === 1 ? '' : 's'}
          </p>
        )}
      </div>

      {renderAZBar()}

      <div className="rounded-xl border border-border bg-surface p-4 sm:p-6">
        {isLoading ? (
          <ul className={GRID}>
            {Array.from({ length: 10 }).map((_, i) => (
              <li key={i}>
                <Skeleton className="h-24 w-full rounded-lg" />
              </li>
            ))}
          </ul>
        ) : isError ? (
          <ErrorState title="Could not load the brands" onRetry={refetch} />
        ) : brands.length === 0 ? (
          <EmptyState
            title="No brands yet"
            description="Brands will appear here once an admin creates them."
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={`No brands match “${query}”`}
            description="Try a different name, or clear the search to see the full directory."
            actionLabel="Clear search"
            onAction={() => setQuery('')}
          />
        ) : filtered.length < SPLIT_FROM ? (
          <BrandGrid brands={filtered} />
        ) : (
          <div className="flex flex-col gap-10">
            {groups.map(([letter, list]) => {
              return (
                <section
                  key={letter}
                  id={`letter-${letter}`}
                  ref={(el) => {
                    sectionRefs.current[letter] = el;
                  }}
                  className="relative scroll-mt-32"
                >
                  <header className="relative mb-4 flex items-baseline gap-3 border-b border-surface-200 pb-2">
                    <h2 className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">
                      {letter}
                    </h2>
                    <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                      {list.length} brand{list.length === 1 ? '' : 's'}
                    </span>
                  </header>

                  <BrandGrid brands={list} />
                </section>
              );
            })}
          </div>
        )}
        {!isLoading && !isError && emptyCount > 0 && emptyCount < brands.length && !query.trim() && (
          <button
            type="button"
            onClick={() => setShowEmpty((shown) => !shown)}
            aria-expanded={showEmpty}
            className="mt-8 w-full rounded-lg border border-border px-4 py-3 text-sm font-medium text-text-secondary hover:border-accent-300 hover:text-accent-600"
          >
            {showEmpty
              ? 'Hide brands without products'
              : `Show ${emptyCount} more brand${emptyCount === 1 ? '' : 's'} without products yet`}
          </button>
        )}
      </div>
    </div>
  );
};

const BrandGrid = ({ brands }) => (
  <ul className={GRID}>
    {brands.map((brand) => (
      <li key={brand.id}>
        <BrandCard brand={brand} />
      </li>
    ))}
  </ul>
);

const BrandCard = ({ brand }) => {
  const productCount = brand.product_count || 0;

  return (
    <Link
      to={`/products?brand=${brand.slug}`}
      className={cn(
        'group relative flex h-36 flex-col items-center justify-center gap-1.5 rounded-lg border border-surface-200 bg-surface-50 px-3 py-3 text-center',
        'transition-all duration-200 ease-out',
        'hover:-translate-y-0.5 hover:scale-[1.02] hover:border-accent-400 hover:shadow-lg hover:shadow-primary-900/10',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-200',
      )}
    >
      <BrandLogo brand={brand} className="h-14 w-14" />
      <span className="w-full truncate text-sm font-semibold text-text-primary">
        {brand.name}
      </span>
      <span className="text-xs text-text-secondary">
        {productCount > 0
          ? `${productCount.toLocaleString()} product${productCount === 1 ? '' : 's'}`
          : 'No products yet'}
      </span>
    </Link>
  );
};

export default BrandsPage;
