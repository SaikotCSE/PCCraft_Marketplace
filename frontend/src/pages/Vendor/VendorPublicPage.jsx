// VendorPublicPage — the public page of one store and what it sells.
import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Mail, Package, Search, Star, Store } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import PageMeta from '@components/common/PageMeta';
import Skeleton from '@components/common/Skeleton';
import ProductBrowser from '@components/products/ProductBrowser';
import ProductGrid from '@components/products/ProductGrid';
import NotFoundPage from '@pages/NotFound/NotFoundPage';
import { paths } from '@routes/routePaths';
import { vendorService } from '@services/vendorService';
import { formatDate } from '@utils/formatters';
import { withChanges } from '@utils/shopFilters';

const VendorPublicPage = () => {
  const { storeSlug } = useParams();

  const { data: store, error, refetch } = useQuery({
    queryKey: ['store', storeSlug],
    queryFn: () => vendorService.publicProfile(storeSlug),
  });
  const fixed = useMemo(() => ({ vendor: store?.id }), [store?.id]);

  if (error?.response?.status === 404) return <NotFoundPage />;
  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <ErrorState title="Could not load this store" onRetry={refetch} />
      </div>
    );
  }
  if (!store) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Skeleton className="h-48 w-full rounded-xl" />
        <ProductGrid isLoading />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageMeta
        title={store.store_name}
        description={store.store_description || `See what ${store.store_name} sells on PCCraft Marketplace.`}
        path={paths.vendorPublic(storeSlug)}
      />
      <header className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="h-32 bg-gradient-to-r from-primary-900 to-primary-700 sm:h-44">
          {store.store_banner && (
            <img src={store.store_banner} alt="" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
          <div className="-mt-14 grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border-4 border-surface bg-surface-100 text-text-secondary">
            {store.store_logo ? (
              <img src={store.store_logo} alt="" className="h-full w-full object-cover" />
            ) : (
              <Store className="h-8 w-8" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-heading text-2xl font-bold text-text-primary">
              {store.store_name}
            </h1>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary">
              <span className="inline-flex items-center gap-1">
                <Star className="h-4 w-4 fill-warning stroke-warning" aria-hidden="true" />
                {store.total_reviews > 0
                  ? `${Number(store.average_rating).toFixed(1)} (${store.total_reviews} reviews)`
                  : 'No reviews yet'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Package className="h-4 w-4" aria-hidden="true" />
                {store.product_count} product{store.product_count === 1 ? '' : 's'}
              </span>
              {store.approved_at && <span>Selling since {formatDate(store.approved_at)}</span>}
              {store.store_contact_email && (
                <a
                  href={`mailto:${store.store_contact_email}`}
                  className="inline-flex items-center gap-1 hover:text-accent-500"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {store.store_contact_email}
                </a>
              )}
            </div>
            {store.store_description && (
              <p className="mt-3 max-w-3xl whitespace-pre-line text-sm text-text-secondary">
                {store.store_description}
              </p>
            )}
            {store.vendor_return_policy && (
              <details className="mt-3 text-sm text-text-secondary">
                <summary className="cursor-pointer font-medium text-text-primary">
                  Return policy
                </summary>
                <p className="mt-1 max-w-3xl whitespace-pre-line">{store.vendor_return_policy}</p>
              </details>
            )}
          </div>
        </div>
      </header>

      <ProductBrowser
        name={`store-${store.id}`}
        fixed={fixed}
        header={() => <StoreSearch />}
        empty={
          <EmptyState
            icon={Package}
            title="Nothing for sale yet"
            description="This store hasn’t listed any products."
          />
        }
      />
    </div>
  );
};

/** Looks for products in this store only. */
const StoreSearch = () => {
  const [query, setQuery] = useSearchParams();
  const search = query.get('search') ?? '';
  const submit = (event) => {
    event.preventDefault();
    const words = new FormData(event.currentTarget).get('search').trim();
    setQuery(withChanges(query, { search: words }), { preventScrollReset: true });
  };
  return (
    <div className="mb-4 mt-8 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-heading text-xl font-bold text-text-primary">Products</h2>
      <form key={search} role="search" onSubmit={submit} className="relative w-full sm:w-72">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
        <input
          type="search"
          name="search"
          defaultValue={search}
          aria-label="Search in this store"
          placeholder="Search in this store"
          className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm focus:border-accent-500 focus:outline-none"
        />
      </form>
    </div>
  );
};

export default VendorPublicPage;
