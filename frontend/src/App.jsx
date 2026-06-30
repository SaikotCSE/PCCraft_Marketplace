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
import { tokenStorage } from '@services/tokenStorage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
    mutations: {
      retry: 0,
    },
  },
});

const App = () => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const silentRefresh = useAuthStore((s) => s.silentRefresh);
  const syncCart = useCartStore((s) => s.syncAnonymousToServer);
  const syncWishlist = useWishlistStore((s) => s.syncAnonymousToServer);
  const [bootReady, setBootReady] = useState(
    // First render keeps `bootReady` in sync with whatever the store
    // already knows, so a fresh anonymous visit never shows a flash.
    () => !tokenStorage.read().refreshToken,
  );

  // On mount:
  //   1. silently refresh the access token from the persisted refresh
  //      token (keeps the user logged in across page reloads);
  //   2. once we (re)have a session, hydrate /profile so any role flip
  //      the server might have applied since the token was issued
  //      lands in the store BEFORE the router renders — otherwise the
  //      user can click a navbar link and hit a stale "role mismatch"
  //      gate before `silentRefresh` finishes;
  //   3. push any anonymous cart/wishlist into the server-side copy.
  // Idempotent across hot reloads — each step is safe to retry.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await silentRefresh();
      if (cancelled) return;
      if (useAuthStore.getState().isAuthenticated) {
        await refreshProfile();
        if (cancelled) return;
        syncCart();
        syncWishlist();
      }
      if (!cancelled) setBootReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [silentRefresh, refreshProfile, syncCart, syncWishlist]);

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
          // Hydrating the auth store from /auth/me/ before mounting the
          // router prevents the "Vendor Dashboard click → silent bounce
          // because localStorage said `customer`" race. The splash is
          // minimal — the navbar background already covers the screen.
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
