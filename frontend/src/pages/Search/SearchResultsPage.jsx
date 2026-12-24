// SearchResultsPage — products for the words in `?q=`, with the filters of
// the shop. A misspelt search shows what the shopper probably meant.
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search as SearchIcon, TrendingUp } from 'lucide-react';

import PageMeta from '@components/common/PageMeta';
import SearchBar from '@components/layout/SearchBar';
import ProductBrowser from '@components/products/ProductBrowser';
import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { paths } from '@routes/routePaths';
import { searchService } from '@services/searchService';
import { SEARCH_SORTS } from '@utils/constants';

const fetchPopular = () => searchService.trendingProducts(10);

const SearchResultsPage = () => {
  const [query] = useSearchParams();
  const words = (query.get('q') ?? '').trim();
  const fixed = useMemo(() => ({ search: words }), [words]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageMeta title={words ? `“${words}”` : 'Search'} hidden />
      <div className="mb-4 md:hidden">
        <SearchBar initialQuery={words} />
      </div>
      {words ? (
        <ProductBrowser
          key={words}
          name="search"
          fetchPage={searchService.products}
          fixed={fixed}
          sorts={SEARCH_SORTS}
          header={({ corrected }) => <SearchHeader words={words} corrected={corrected} />}
          empty={
            <NothingFound
              title={`No results for “${words}”`}
              description="Check the spelling, use fewer words, or try one of these searches."
            />
          }
        />
      ) : (
        <>
          <h1 className="mb-6 text-2xl font-bold text-text-primary sm:text-3xl">Search PCCraft</h1>
          <NothingFound
            title="What are you looking for?"
            description="Type a product, a brand or a category into the search box."
          />
        </>
      )}
    </div>
  );
};

const SearchHeader = ({ words, corrected }) => (
  <header className="mb-6">
    <h1 className="break-words text-2xl font-bold text-text-primary sm:text-3xl">
      Results for “{corrected ?? words}”
    </h1>
    {corrected && (
      <p className="mt-1 text-sm text-text-secondary">
        Nothing matches “{words}”, so we searched for “{corrected}” instead.
      </p>
    )}
  </header>
);

/** A dead end with two ways out: other searches, and popular products. */
const NothingFound = ({ title, description }) => {
  const { data: trending } = useQuery({
    queryKey: ['search', 'trending'],
    queryFn: searchService.trending,
    staleTime: 60 * 60_000,
  });
  const searches = (trending?.results ?? []).slice(0, 8);

  return (
    <div className="space-y-8">
      <div className="flex flex-col items-center rounded-xl border border-dashed border-surface-300 bg-surface-50 px-6 py-12 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-full bg-surface-100 text-text-secondary">
          <SearchIcon className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2 className="mt-4 break-words font-heading text-lg font-semibold text-text-primary">
          {title}
        </h2>
        <p className="mt-2 max-w-md text-sm text-text-secondary">{description}</p>
        {searches.length > 0 && (
          <>
            <p className="mt-6 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              Popular searches
            </p>
            <ul className="mt-2 flex flex-wrap justify-center gap-2">
              {searches.map(({ query }) => (
                <li key={query}>
                  <Link
                    to={`${paths.search()}?q=${encodeURIComponent(query)}`}
                    className="block rounded-full border border-border bg-surface px-3 py-1 text-sm font-medium text-text-primary hover:border-accent-300 hover:text-accent-600"
                  >
                    {query}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <RecommendationCarousel inset={false} title="Popular on PCCraft" fetchFn={fetchPopular} />
    </div>
  );
};

export default SearchResultsPage;
