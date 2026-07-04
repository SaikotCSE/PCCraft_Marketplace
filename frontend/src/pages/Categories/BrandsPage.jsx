// BrandsPage — public brand directory.
//
// A → Z directory of every active brand on PCCraft. Renders real brand
// logos (Brand.logo ImageField exposed by the backend) in a neutral
// bounding box so transparent PNGs (AMD, ASUS, Corsair, …) look
// consistent regardless of the brand's own colors. When a brand has
// no uploaded logo yet we fall back to a deterministic initials tile
// keyed off a fixed palette (not the same navy square for everyone),
// so the page never looks half-broken while the catalog fills out.
//
// Design tokens are reused from the global theme (`globals.css`):
//   • accent #6366F1 family (--color-accent-500)
//   • neutral surfaces (--color-surface-{50,100,200,300})
//   • search input matches the navbar SearchBar chrome
//     (h-10, rounded-md, border-primary-900/10,
//     focus-within:border-accent-400) so it does not feel bolted-on.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, X, Sparkles } from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import { brandService } from '@/services/brandService';
import Skeleton from '@/components/common/Skeleton';
import EmptyState from '@/components/common/EmptyState';
import { cn } from '@/utils/cn';
import { mediaUrl } from '@/utils/mediaUrl';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Deterministic, muted palette for the initials fallback. Picked to
// look intentional on a white card and to give each brand its own
// tone instead of the same indigo square for every row.
const FALLBACK_PALETTE = [
  { bg: '#EEF2FF', fg: '#4338CA' }, // indigo
  { bg: '#F1F5F9', fg: '#0F172A' }, // slate
  { bg: '#FEF3C7', fg: '#92400E' }, // amber
  { bg: '#FFE4E6', fg: '#9F1239' }, // rose
  { bg: '#D1FAE5', fg: '#065F46' }, // emerald
  { bg: '#EDE9FE', fg: '#5B21B6' }, // violet
  { bg: '#CFFAFE', fg: '#155E75' }, // cyan
  { bg: '#FFEDD5', fg: '#9A3412' }, // orange
];

const paletteFor = (name = '') => {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_PALETTE[h % FALLBACK_PALETTE.length];
};

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

const letterKey = (name = '') => {
  const ch = (name[0] || '').toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
};

const BrandsPage = () => {
  usePageTitle('Brands · PCCraft');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['brands-list'],
    queryFn: () => brandService.list(),
  });

  const brands = useMemo(() => {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.results)) return data.results;
    return [];
  }, [data]);

  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter((b) => b.name.toLowerCase().includes(q));
  }, [brands, query]);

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
  const featuredCount = useMemo(
    () => brands.filter((b) => b.is_featured).length,
    [brands],
  );

  // Scroll-spy: track which letter section is closest to the top
  // of the viewport and use it to highlight the matching letter in
  // both the hero A-Z bar and the sticky-on-scroll letter rail.
  const [activeLetter, setActiveLetter] = useState(null);
  const sectionRefs = useRef({});

  useEffect(() => {
    const refs = Object.values(sectionRefs.current).filter(Boolean);
    if (refs.length === 0) return undefined;

    // Use the top portion of the viewport (just under the sticky
    // header) so the active letter flips as the user scrolls past
    // a section header rather than when the last row enters.
    const observer = new IntersectionObserver(
      (entries) => {
        // Pick the topmost intersecting section that is above the
        // fold line (rootMargin trims the viewport to its top 30%).
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          const id = visible[0].target.id.replace('letter-', '');
          setActiveLetter(id);
        }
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

  // When there is no active section yet (very top of page), fall back
  // to the first available letter so the rail is never blank.
  useEffect(() => {
    if (activeLetter == null && groups[0]) {
      setActiveLetter(groups[0][0]);
    }
  }, [activeLetter, groups]);

  const renderAZBar = (sticky = false) => {
    if (isLoading || isError || availableLetters.size === 0) return null;
    return (
      <nav
        aria-label="Jump to letter"
        className={cn(
          'flex flex-wrap gap-1 rounded-lg border border-border bg-surface p-2',
          sticky && 'sticky top-28 z-20 shadow-sm backdrop-blur',
        )}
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
      {/* ─────────────────────────────────────────────────────────
          Hero / Header — no module label in user-visible copy,
          confident type, stat line for at-a-glance context.
         ───────────────────────────────────────────────────────── */}
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Brand directory
          </p>
          <h1 className="mt-1 font-heading text-3xl font-bold text-text-primary sm:text-4xl">
            Brands
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-text-secondary sm:text-base">
            Every active manufacturer on PCCraft, grouped A → Z. Pick a
            brand to jump straight to its product listing.
          </p>
        </div>

        {!isLoading && !isError && brands.length > 0 && (
          <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-xs uppercase tracking-wide text-text-secondary">
                Brands
              </dt>
              <dd className="font-heading text-xl font-bold text-text-primary">
                {brands.length.toLocaleString()}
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
            {featuredCount > 0 && (
              <div className="flex items-center gap-1.5 text-xs text-text-secondary">
                <Sparkles className="h-3.5 w-3.5 text-accent-500" />
                <span>{featuredCount} featured</span>
              </div>
            )}
          </dl>
        )}
      </header>

      {/* ─────────────────────────────────────────────────────────
          Search + summary line — input matches the navbar
          SearchBar chrome so it doesn't feel bolted-on.
         ───────────────────────────────────────────────────────── */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form
          role="search"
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
            {filtered.length !== brands.length && (
              <> of {brands.length}</>
            )}{' '}
            brand{brands.length === 1 ? '' : 's'}
          </p>
        )}
      </div>

      {/* Hero A → Z jump bar */}
      <div className="mb-4">{renderAZBar(false)}</div>

      {/* ─────────────────────────────────────────────────────────
          Body — letter sections with watermark + sticky rail.
         ───────────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-6">
        {isLoading ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <li key={i}>
                <Skeleton className="h-24 w-full rounded-lg" />
              </li>
            ))}
          </ul>
        ) : isError ? (
          <EmptyState
            title="Brands couldn't load"
            description="Something went wrong fetching the brand directory. Please try again in a moment."
          />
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
        ) : (
          <div className="flex flex-col gap-10">
            {groups.map(([letter, list]) => {
              const isActiveLetter = activeLetter === letter;
              return (
                <section
                  key={letter}
                  id={`letter-${letter}`}
                  ref={(el) => {
                    sectionRefs.current[letter] = el;
                  }}
                  className="relative scroll-mt-32"
                >
                  {/* Section watermark — large faint letter acts as
                      a strong visual anchor for the section header. */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute -top-4 left-0 select-none font-display text-[120px] leading-none transition-colors sm:text-[160px]',
                      isActiveLetter
                        ? 'text-accent-500/15'
                        : 'text-surface-300/60',
                    )}
                  >
                    {letter}
                  </span>

                  <header className="relative mb-4 flex items-baseline gap-3 border-b border-surface-200 pb-2">
                    <h2 className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">
                      {letter}
                    </h2>
                    <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                      {list.length} brand{list.length === 1 ? '' : 's'}
                    </span>
                  </header>

                  <ul className="relative grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {list.map((b) => (
                      <li key={b.id ?? b.slug}>
                        <BrandCard brand={b} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// BrandCard — single brand tile. Logo (real or initials fallback)
// in a 64×64 neutral bounding box, name + live product count, hover
// lift + shadow + scale. Click → /products?brand=<slug>.
//
// Logo resolution order — tried sequentially via <img onError>, each
// step nudging the state machine one level deeper until the initials
// tile is reached. The state lives on the component so a CDN hiccup
// for one brand never blanks out the rest of the directory.
//
//   1. brand.logo   — uploaded file (Brand.logo ImageField)
//   2. CDN logo     — logo.clearbit.com keyed off the brand's website
//                     domain (this is what G2/StackShare use to show
//                     real trademarks without bundling each one).
//   3. /brands/<slug>.svg — bundled SVG mark shipped with the app
//   4. Deterministic initials tile — palette keyed off brand name.
const LOGO_BBOX =
  'grid h-16 w-16 place-items-center overflow-hidden rounded-md bg-surface-50';

const hostnameFromWebsite = (url) => {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

// Google S2 favicon service — returns the brand's actual site favicon
// upscaled to 128×128. Same approach StackOverflow / PCPartPicker use
// to render real trademarks without bundling each mark. Free, no API
// key, and the cache hit rate is very high because every brand's
// primary domain already publishes a favicon.
const cdnLogoUrl = (website) => {
  const host = hostnameFromWebsite(website);
  if (!host) return null;
  return `https://www.google.com/s2/favicons?domain=${host}&sz=128`;
};

const BrandCard = ({ brand }) => {
  const palette = paletteFor(brand.name);
  const productCount = brand.product_count || 0;

  // Build the full candidate chain so the <img onError> handler can
  // step through it. State starts at index 0; on error we advance.
  // The uploaded ``brand.logo`` is a backend-relative ``/media/...``
  // URL, which Vite doesn't proxy — resolve it via ``mediaUrl`` so the
  // <img> points at the Django dev server. The CDN favicon step is
  // already absolute (https://...); the bundled SVG lives in ``public/``
  // and is served by Vite directly so we leave it untouched.
  const sources = [
    brand.logo ? mediaUrl(brand.logo) : null,
    cdnLogoUrl(brand.website),
    brand.slug ? `/brands/${brand.slug}.svg` : null,
  ].filter(Boolean);

  const [sourceIdx, setSourceIdx] = useState(0);
  const logoUrl = sources[sourceIdx] || null;
  const fellBack = !logoUrl;

  return (
    <Link
      to={`/products?brand=${brand.slug}`}
      className={cn(
        'group relative flex h-28 flex-col items-center justify-center gap-1.5 rounded-lg border border-surface-200 bg-surface-50 px-3 py-3 text-center',
        'transition-all duration-200 ease-out',
        'hover:-translate-y-0.5 hover:scale-[1.02] hover:border-accent-400 hover:shadow-lg hover:shadow-primary-900/10',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-200',
      )}
      aria-label={`${brand.name} — ${productCount} product${productCount === 1 ? '' : 's'}`}
    >
      {!fellBack ? (
        <span className={LOGO_BBOX}>
          <img
            src={logoUrl}
            alt={brand.name}
            loading="lazy"
            // Walk down the chain on every load failure. The bundled
            // SVG and initials tile are always reachable because they
            // ship with the build, so the directory never renders
            // broken-image icons.
            onError={() => {
              if (sourceIdx < sources.length - 1) setSourceIdx(sourceIdx + 1);
            }}
            className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105"
          />
        </span>
      ) : (
        <span
          className={LOGO_BBOX}
          style={{ backgroundColor: palette.bg, color: palette.fg }}
          aria-hidden="true"
        >
          <span className="font-heading text-lg font-bold">{initials(brand.name)}</span>
        </span>
      )}
      <span className="line-clamp-1 w-full text-xs font-semibold text-text-primary">
        {brand.name}
      </span>
      <span className="text-[11px] text-text-secondary">
        {productCount > 0
          ? `${productCount.toLocaleString()} product${productCount === 1 ? '' : 's'}`
          : 'No products yet'}
      </span>
    </Link>
  );
};

export default BrandsPage;