// AdminReviewsPage — hide or restore reviews, and remove vendors' replies.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, MessageSquare, MessageSquareOff, X } from 'lucide-react';
import toast from 'react-hot-toast';

import ConfirmDialog from '@components/common/ConfirmDialog';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import { SearchField } from '@components/common/TableFilters';
import Pagination from '@components/products/Pagination';
import StarRating from '@components/products/StarRating';
import { useDebounce } from '@hooks/useDebounce';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { reviewService } from '@services/reviewService';
import { cn } from '@utils/cn';
import { formatDate } from '@utils/formatters';

const PAGE_SIZE = 25;
const NO_FILTERS = { search: '', hidden: '', rating: '' };
const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'helpful', label: 'Most helpful' },
  { value: 'rating_high', label: 'Highest rating' },
  { value: 'rating_low', label: 'Lowest rating' },
];
const SELECT =
  'rounded-md border border-border bg-surface py-1.5 pl-2 pr-7 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400';

// `applies` picks the selected reviews that an action makes sense for.
const ACTIONS = {
  hide: {
    label: 'Hide',
    Icon: EyeOff,
    className: 'text-amber-700 hover:bg-amber-50',
    tone: 'danger',
    description: 'Hidden reviews leave the product page and no longer count towards its rating.',
    applies: (review) => !review.is_hidden,
    run: (id) => reviewService.adminModerate(id, true),
  },
  restore: {
    label: 'Restore',
    Icon: Eye,
    className: 'text-emerald-700 hover:bg-emerald-50',
    tone: 'primary',
    description: 'Shoppers see them on the product page again.',
    applies: (review) => review.is_hidden,
    run: (id) => reviewService.adminModerate(id, false),
  },
  removeReply: {
    label: 'Remove reply',
    Icon: MessageSquareOff,
    className: 'text-danger-700 hover:bg-red-50',
    tone: 'danger',
    description: "The vendor's reply is deleted. The review itself stays.",
    applies: (review) => Boolean(review.vendor_reply),
    run: (id) => reviewService.adminRemoveReply(id),
  },
};

const countOf = (n) => `${n} review${n === 1 ? '' : 's'}`;

const AdminReviewsPage = () => {
  usePageTitle('Reviews · Admin · PCCraft');
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState(NO_FILTERS);
  const [ordering, setOrdering] = useState('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm] = useState(null); // { action, reviews }
  const search = useDebounce(filters.search.trim(), 300);

  const params = {
    search: search || undefined,
    is_hidden: filters.hidden || undefined,
    rating: filters.rating || undefined,
    ordering,
    page,
    page_size: PAGE_SIZE,
  };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin-reviews', params],
    queryFn: () => reviewService.adminList(params),
    placeholderData: keepPreviousData,
  });
  const results = data?.results ?? [];
  // Only what is on the screen can be acted on.
  const chosen = results.filter((review) => selected.has(review.id));
  const isFiltered = Object.values(filters).some(Boolean);

  const change = (patch) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
    setSelected(new Set());
  };
  const toggle = (id) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const act = useMutation({
    mutationFn: async ({ action, reviews }) => {
      const outcomes = await Promise.allSettled(reviews.map(({ id }) => ACTIONS[action].run(id)));
      return outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
    },
    // The API client reports the ones that failed.
    onSuccess: (done, { action }) => {
      if (done > 0) toast.success(`${ACTIONS[action].label}: ${countOf(done)} done.`);
      setSelected(new Set());
    },
    onSettled: () => {
      setConfirm(null);
      for (const key of ['admin-reviews', 'reviews', 'rating-breakdown']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });

  const ActionButtons = ({ reviews }) =>
    Object.entries(ACTIONS).map(([action, { label, Icon, className, applies }]) => {
      const targets = reviews.filter(applies);
      if (targets.length === 0) return null;
      return (
        <button
          key={action}
          type="button"
          onClick={() => setConfirm({ action, reviews: targets })}
          className={cn(
            'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold',
            className,
          )}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
          {reviews.length > 1 && ` (${targets.length})`}
        </button>
      );
    });

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-heading text-2xl font-bold text-text-primary">Reviews</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Hide reviews that break the rules, and remove vendor replies
          {data ? ` · ${data.pagination.total_items.toLocaleString()} found` : ''}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface-200 bg-surface-50 p-3">
        <SearchField
          value={filters.search}
          onChange={(value) => change({ search: value })}
          placeholder="Search text, reviewer, product or store…"
        />
        <select
          aria-label="Visibility"
          value={filters.hidden}
          onChange={(e) => change({ hidden: e.target.value })}
          className={SELECT}
        >
          <option value="">Visible and hidden</option>
          <option value="false">Visible only</option>
          <option value="true">Hidden only</option>
        </select>
        <select
          aria-label="Rating"
          value={filters.rating}
          onChange={(e) => change({ rating: e.target.value })}
          className={SELECT}
        >
          <option value="">Any rating</option>
          {[5, 4, 3, 2, 1].map((stars) => (
            <option key={stars} value={stars}>
              {stars} star{stars === 1 ? '' : 's'}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort"
          value={ordering}
          onChange={(e) => {
            setOrdering(e.target.value);
            setPage(1);
          }}
          className={SELECT}
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {isFiltered && (
          <button
            type="button"
            onClick={() => change(NO_FILTERS)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-100"
          >
            <X className="h-3 w-3" /> Clear
          </button>
        )}
      </div>

      {chosen.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-300 bg-accent-50 px-3 py-2 text-sm">
          <span className="font-semibold text-accent-700">{countOf(chosen.length)} selected</span>
          <ActionButtons reviews={chosen} />
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="ml-auto text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            Clear selection
          </button>
        </div>
      )}

      {isPending ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" rounded="rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load the reviews" onRetry={refetch} />
      ) : results.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={isFiltered ? 'No reviews match your filters' : 'No reviews yet'}
          actionLabel={isFiltered ? 'Clear filters' : undefined}
          onAction={() => change(NO_FILTERS)}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-surface-50 text-left text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all on this page"
                    checked={chosen.length === results.length}
                    onChange={() =>
                      setSelected(
                        chosen.length === results.length
                          ? new Set()
                          : new Set(results.map((review) => review.id)),
                      )
                    }
                    className="h-4 w-4 rounded border-border"
                  />
                </th>
                <th className="px-3 py-2.5">Product</th>
                <th className="px-3 py-2.5">Review</th>
                <th className="px-3 py-2.5">Written</th>
                <th className="px-3 py-2.5 text-right">Helpful</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {results.map((review) => (
                <tr
                  key={review.id}
                  className={cn('align-top', review.is_hidden && 'bg-surface-100')}
                >
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select the review by ${review.user.full_name}`}
                      checked={selected.has(review.id)}
                      onChange={() => toggle(review.id)}
                      className="h-4 w-4 rounded border-border"
                    />
                  </td>
                  <td className="max-w-56 px-3 py-3">
                    <Link
                      to={paths.productDetail(review.product.slug)}
                      className="line-clamp-2 font-medium text-text-primary hover:text-accent-600 hover:underline"
                    >
                      {review.product.name}
                    </Link>
                    <span className="block text-xs text-text-secondary">
                      {review.vendor.store_name}
                    </span>
                  </td>
                  <td className="min-w-72 max-w-lg px-3 py-3">
                    <span className="flex flex-wrap items-center gap-2">
                      <StarRating value={review.rating} size="xs" readOnly />
                      <span className="font-medium text-text-primary">{review.title}</span>
                      {review.is_hidden && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase text-red-700">
                          Hidden
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block whitespace-pre-line text-text-secondary">
                      {review.body}
                    </span>
                    {review.vendor_reply && (
                      <span className="mt-2 block border-l-2 border-accent-300 pl-2 text-xs text-text-secondary">
                        Vendor: {review.vendor_reply}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-text-secondary">
                    {review.user.full_name}
                    <span className="block whitespace-nowrap text-xs">
                      {formatDate(review.created_at)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right text-text-primary">{review.helpful_count}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-col items-end gap-1">
                      <ActionButtons reviews={[review]} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.pagination.total_pages > 1 && (
        <Pagination pagination={data.pagination} onPageChange={setPage} />
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => act.mutate(confirm)}
        loading={act.isPending}
        title={confirm ? `${ACTIONS[confirm.action].label}: ${countOf(confirm.reviews.length)}?` : ''}
        description={confirm && ACTIONS[confirm.action].description}
        confirmLabel={confirm && ACTIONS[confirm.action].label}
        tone={confirm ? ACTIONS[confirm.action].tone : 'danger'}
      />
    </div>
  );
};

export default AdminReviewsPage;
