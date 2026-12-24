// ReturnsPage — the customer's return requests.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import Pagination from '@components/products/Pagination';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { returnService } from '@services/returnService';
import { RETURN_REASON_LABELS } from '@utils/constants';
import { formatDate } from '@utils/formatters';

const ReturnsPage = () => {
  usePageTitle('My returns · PCCraft');
  const navigate = useNavigate();
  const [page, setPage] = useState(1);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['returns', 'list', page],
    queryFn: () => returnService.listMyReturns({ page }),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-bold text-text-primary">My returns</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Your open and past return requests.
          </p>
        </div>
        <Link
          to={paths.orders()}
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:border-accent-500"
        >
          View orders
        </Link>
      </div>

      {isPending ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" rounded="rounded-lg" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load your returns" onRetry={refetch} />
      ) : data.results.length === 0 ? (
        <EmptyState
          icon={Undo2}
          title="No return requests"
          description="You can request a return from an order's page, within 7 days of delivery."
          actionLabel="View orders"
          onAction={() => navigate(paths.orders())}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
                <tr>
                  <th className="px-4 py-3">Return</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Requested</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.results.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => navigate(paths.returnDetail(row.id))}
                    className="cursor-pointer transition hover:bg-surface-50"
                  >
                    <td className="px-4 py-3">
                      <Link
                        to={paths.returnDetail(row.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="whitespace-nowrap font-mono text-xs font-semibold text-text-primary hover:text-accent-600 hover:underline"
                      >
                        {row.return_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-text-primary">
                      {row.product_name}
                      <span className="block font-mono text-xs text-text-secondary">
                        {row.order_number}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-text-secondary">
                      {formatDate(row.created_at)}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">
                      {RETURN_REASON_LABELS[row.reason]}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.pagination.total_pages > 1 && (
            <Pagination className="mt-6" pagination={data.pagination} onPageChange={setPage} />
          )}
        </>
      )}
    </section>
  );
};

export default ReturnsPage;
