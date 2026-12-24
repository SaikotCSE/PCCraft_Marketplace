// App — the top-level component.
//
// Composition order matters:
//   QueryClientProvider — every component below may issue React Query
//                          requests; place it as close to the leaves
//                          as possible but above the router.
//   BrowserRouter       — provided implicitly by AppRouter via
//                          createBrowserRouter; we don't double-wrap.
//   AppRouter           — the route tree itself.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import AppRouter from '@/routes/AppRouter';
import ErrorBoundary from '@components/common/ErrorBoundary';
import { useAuthStore } from '@/context/useAuthStore';
import { useCartStore } from '@/context/useCartStore';
import { useWishlistStore } from '@/context/useWishlistStore';
import { secondsLeft } from '@utils/jwt';

/** Once more, unless the server understood the request and refused it. */
const retry = (count, error) => count < 1 && !(error.response?.status < 500);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
    mutations: {
      retry: 0,
    },
  },
});

// What the server answered one person must not be shown to the next.
const userId = ({ isAuthenticated, user }) => (isAuthenticated ? user?.id : null);
useAuthStore.subscribe((state, previous) => {
  if (userId(state) !== userId(previous)) queryClient.clear();
});

const isTokenGood = () => secondsLeft(useAuthStore.getState().accessToken) > 30;

const App = () => {
  // Whose cart and wishlist to show; null for visitors, vendors and admins.
  const customerId = useAuthStore((s) =>
    s.isAuthenticated && s.role === 'customer' ? s.user?.id : null,
  );
  // Somebody whose token has run out waits for a new one. Everybody else
  // sees the page at once.
  const [bootReady, setBootReady] = useState(
    () => !useAuthStore.getState().isAuthenticated || isTokenGood(),
  );

  // Learn what changed about the user since the last visit, such as the
  // role. A new session comes with the profile. (Since the first render,
  // another tab may have signed out or got a new token.)
  useEffect(() => {
    const { isAuthenticated, refreshSession, refreshProfile } = useAuthStore.getState();
    if (isAuthenticated && !isTokenGood()) {
      refreshSession().finally(() => setBootReady(true));
      return;
    }
    setBootReady(true);
    if (isAuthenticated) refreshProfile();
  }, []);

  // Load the cart and wishlist when a customer signs in (which also adds
  // what they collected before), and forget them when that customer leaves.
  useEffect(() => {
    if (!bootReady || !customerId) return undefined;
    useCartStore.getState().fetch().catch(() => {});
    useWishlistStore.getState().fetch().catch(() => {});
    return () => {
      useCartStore.getState().forgetServerRows();
      useWishlistStore.getState().forgetServerRows();
    };
  }, [bootReady, customerId]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Top-level safety net: catches render errors anywhere above
          the router (auth context, layout chrome, query client) so
          the page never goes fully blank. Per-page boundaries inside
          AppRouter handle errors that originate inside a page. */}
      <ErrorBoundary scope="app">
        {bootReady ? (
          <AppRouter />
        ) : (
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-screen items-center justify-center bg-surface-50 text-sm text-text-secondary"
          >
            <span className="animate-pulse">Signing you in…</span>
          </div>
        )}
      </ErrorBoundary>
    </QueryClientProvider>
  );
};

export default App;
