// CartDrawer — slide-over panel mounted in AppLayout.
//
// Opens from the right when useUIStore.isCartDrawerOpen is true.
// Closes on backdrop click, ESC key, the close button, or a change of page.
//
// Renders the same <CartItem> rows + <CartSummary> the CartPage uses. The
// rows scroll; the summary is in `compact` mode and stays in view below them.
//
// Visitors see the cart this browser remembers; checkout asks them to sign in.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { X, ShoppingBag } from 'lucide-react';

import { useUIStore } from '@context/useUIStore';
import { useCartStore } from '@context/useCartStore';
import { useDialog } from '@hooks/useDialog';
import CartItem from '@components/cart/CartItem';
import CartSummary from '@components/cart/CartSummary';
import Skeleton from '@components/common/Skeleton';
import EmptyState from '@components/common/EmptyState';
import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { recommendationService } from '@services/recommendationService';
import { paths } from '@routes/routePaths';

const fetchPopular = () => recommendationService.getTrending({ limit: 10 });

const CartDrawer = () => {
  const isOpen = useUIStore((s) => s.isCartDrawerOpen);
  const close = useUIStore((s) => s.closeCartDrawer);
  const items = useCartStore((s) => s.items);
  const isLoading = useCartStore((s) => s.isLoading);
  const fetch = useCartStore((s) => s.fetch);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const ref = useDialog(close, isOpen);

  // The closed drawer waits just outside the screen. Its suggestions are only
  // worth loading once somebody has opened it.
  const [wasOpened, setWasOpened] = useState(false);
  if (isOpen && !wasOpened) setWasOpened(true);

  useEffect(() => {
    close();
  }, [pathname, close]);

  // Pull fresh cart whenever the drawer opens (server is source of truth).
  useEffect(() => {
    if (isOpen) fetch().catch(() => {});
  }, [isOpen, fetch]);

  return createPortal(
    <div>
      <div
        onClick={close}
        className={`fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity duration-200 ${
          isOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden="true"
      />

      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Shopping cart"
        inert={!isOpen}
        tabIndex={-1}
        className={`fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col bg-surface outline-none transition-transform duration-300 sm:max-w-lg ${
          isOpen ? 'translate-x-0 shadow-2xl' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-accent-500" />
            <h2 className="font-heading text-lg font-semibold text-text-primary">Your cart</h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close cart"
            className="rounded-md p-2 text-text-secondary hover:bg-surface-100 hover:text-text-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading && items.length === 0 ? (
            <ul className="space-y-3">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex gap-3 rounded-lg border border-border p-3">
                  <Skeleton className="h-20 w-20" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                    <Skeleton className="h-8 w-1/2" />
                  </div>
                </li>
              ))}
            </ul>
          ) : items.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="Your cart is empty"
              description="Add some products to get started."
              actionLabel="Browse products"
              onAction={() => {
                close();
                navigate(paths.products());
              }}
            />
          ) : (
            <ul className="space-y-3">
              {items.map((item) => (
                <CartItem key={item.id} item={item} compact />
              ))}
            </ul>
          )}

          {wasOpened && (
            <div className="-mx-5 mt-4 border-t border-border">
              <RecommendationCarousel title="Popular right now" fetchFn={fetchPopular} />
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-border bg-surface-50 px-5 py-4">
            <CartSummary compact />
            <Link
              to={paths.cart()}
              onClick={close}
              className="mt-3 block text-center text-sm font-medium text-accent-500 hover:text-accent-600"
            >
              View full cart
            </Link>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default CartDrawer;
