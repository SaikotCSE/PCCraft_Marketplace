// CartPage — full-page view of the user's cart.
//
// Two-column layout on lg+ (items left, summary right). On mobile it
// collapses to a single column with the summary at the bottom.
//
// Visitors see the cart this browser remembers; checkout asks them to sign
// in, which moves those rows to their account (see useCartStore).
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import { useCartStore } from '@context/useCartStore';
import CartItem from '@components/cart/CartItem';
import CartSummary from '@components/cart/CartSummary';
import Skeleton from '@components/common/Skeleton';
import EmptyState from '@components/common/EmptyState';
import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { recommendationService } from '@services/recommendationService';
import { paths } from '@routes/routePaths';

const CartPage = () => {
  usePageTitle('Cart · PCCraft');

  const items = useCartStore((s) => s.items);
  const isLoading = useCartStore((s) => s.isLoading);
  const fetch = useCartStore((s) => s.fetch);
  const error = useCartStore((s) => s.error);
  const navigate = useNavigate();

  useEffect(() => {
    fetch().catch(() => {}); // shown through `error`
  }, [fetch]);

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">Your cart</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Review items, adjust quantities, and continue to checkout.
          </p>
        </div>
        <Link
          to={paths.products()}
          className="hidden text-sm font-medium text-accent-500 hover:text-accent-600 sm:block"
        >
          ← Continue shopping
        </Link>
      </div>

      {error && (
        <p className="mb-4 rounded-md border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger-700">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          {isLoading && items.length === 0 ? (
            <ul className="space-y-3">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex gap-4 rounded-lg border border-border p-4">
                  <Skeleton className="h-24 w-24" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-1/2" />
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-8 w-1/3" />
                  </div>
                </li>
              ))}
            </ul>
          ) : items.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="Your cart is empty"
              description="Find something you love in the catalog."
              actionLabel="Browse products"
              onAction={() => navigate(paths.products())}
            />
          ) : (
            <ul className="space-y-3">
              {items.map((item) => (
                <CartItem key={item.id} item={item} />
              ))}
            </ul>
          )}
        </div>

        <div>
          {items.length > 0 && <CartSummary />}
        </div>
      </div>

      <RecommendationCarousel
        inset={false}
        title="You might also need"
        fetchFn={() => recommendationService.getTrending({ limit: 10 })}
      />
    </section>
  );
};

export default CartPage;