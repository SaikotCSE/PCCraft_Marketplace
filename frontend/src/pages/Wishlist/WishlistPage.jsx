// WishlistPage — saved products in a responsive grid.
//
// Visitors see what this browser remembers and are invited to sign in,
// which moves those rows to their account (see useWishlistStore).
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Heart } from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import { useWishlistStore } from '@context/useWishlistStore';
import { useAuthStore } from '@context/useAuthStore';
import WishlistCard from '@components/wishlist/WishlistCard';
import Skeleton from '@components/common/Skeleton';
import EmptyState from '@components/common/EmptyState';
import { paths } from '@routes/routePaths';

const WishlistPage = () => {
  usePageTitle('Wishlist · PCCraft');

  const items = useWishlistStore((s) => s.items);
  const isLoading = useWishlistStore((s) => s.isLoading);
  const fetch = useWishlistStore((s) => s.fetch);
  const error = useWishlistStore((s) => s.error);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const navigate = useNavigate();

  useEffect(() => {
    fetch().catch(() => {}); // shown through `error`
  }, [fetch]);

  const isEmpty = !isLoading && items.length === 0;

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">
            Your wishlist
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {items.length} saved product{items.length === 1 ? '' : 's'}.
            {!isAuthenticated && items.length > 0 && (
              <>
                {' '}
                <Link
                  to={`${paths.login()}?next=${paths.wishlist()}`}
                  className="text-accent-500 hover:text-accent-600"
                >
                  Sign in
                </Link>{' '}
                to keep them on every device.
              </>
            )}
          </p>
        </div>
        <Link
          to={paths.products()}
          className="hidden text-sm font-medium text-accent-500 hover:text-accent-600 sm:block"
        >
          ← Keep browsing
        </Link>
      </div>

      {error && (
        <p className="mb-4 rounded-md border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger-700">
          {error}
        </p>
      )}

      {isLoading && items.length === 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="space-y-3 rounded-xl border border-border p-4">
              <Skeleton className="aspect-square w-full" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-9 w-full" />
            </li>
          ))}
        </ul>
      ) : isEmpty ? (
        <EmptyState
          icon={Heart}
          title="Nothing saved yet"
          description="Tap the heart icon on any product to save it for later."
          actionLabel="Find products you love"
          onAction={() => navigate(paths.products())}
        />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <li key={item.id}>
              <WishlistCard item={item} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default WishlistPage;