// StockAlert — what a sold-out product offers instead of "Add to cart": one
// email when it's back. Visitors sign in first, so we know where to send it.
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, Loader2 } from 'lucide-react';

import { useAuthStore } from '@context/useAuthStore';
import { paths } from '@routes/routePaths';
import { productService } from '@services/productService';

const BUTTON =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-accent-500 px-3 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:opacity-60';

const StockAlert = ({ slug }) => {
  const { isAuthenticated, role, user } = useAuthStore();
  const isCustomer = isAuthenticated && role === 'customer';
  const queryClient = useQueryClient();
  const queryKey = ['stock-alert', slug];

  const { data: subscribed, isPending } = useQuery({
    queryKey,
    queryFn: () => productService.stockAlert(slug),
    enabled: isCustomer,
  });
  const change = useMutation({
    mutationFn: (wanted) => productService.setStockAlert(slug, wanted),
    onSuccess: (answer) => queryClient.setQueryData(queryKey, answer),
  });

  if (!isAuthenticated) {
    return (
      <Link
        to={`${paths.login()}?next=${encodeURIComponent(paths.productDetail(slug))}`}
        className={BUTTON}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        Sign in to get an email when it’s back
      </Link>
    );
  }
  // Vendors and admins can't shop.
  if (!isCustomer) return null;

  return (
    <div aria-live="polite">
      {subscribed ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-accent-50 px-4 py-3 text-sm">
          <BellRing className="h-4 w-4 shrink-0 text-accent-700" aria-hidden="true" />
          <p className="min-w-0 flex-1 break-words text-text-primary">
            We’ll email {user?.email} when it’s back.
          </p>
          <button
            type="button"
            onClick={() => change.mutate(false)}
            disabled={change.isPending}
            className="font-semibold text-accent-700 hover:underline disabled:opacity-60"
          >
            Never mind
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => change.mutate(true)}
          disabled={isPending || change.isPending}
          className={BUTTON}
        >
          {change.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Bell className="h-4 w-4" aria-hidden="true" />
          )}
          Email me when it’s back
        </button>
      )}
    </div>
  );
};

export default StockAlert;
