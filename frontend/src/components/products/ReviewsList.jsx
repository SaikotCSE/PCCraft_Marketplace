// ReviewsList — public review feed for a product detail page.
//
// Combines:
//   - RatingSummary (overall average + star distribution bars)
//   - Sort + filter dropdown
//   - List of ReviewCards with pagination
//   - "Write a review" CTA gated by reviewService.canReviewGlobal()
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, MessageSquare } from 'lucide-react';
import toast from 'react-hot-toast';

import Pagination from './Pagination';
import RatingBreakdown from './RatingBreakdown';
import ReviewCard from './ReviewCard';
import WriteReviewModal from './WriteReviewModal';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Skeleton from '@/components/common/Skeleton';
import EmptyState from '@/components/common/EmptyState';
import { useAuthStore } from '@/context/useAuthStore';
import { reviewService } from '@/services/reviewService';

const ORDERING_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'helpful', label: 'Most helpful' },
  { value: 'rating_high', label: 'Highest rating' },
  { value: 'rating_low', label: 'Lowest rating' },
];

const ReviewsList = ({ productSlug, productName }) => {
  const qc = useQueryClient();
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  const isCustomer = useAuthStore((s) => s.isAuthenticated && s.role === 'customer');

  const [ordering, setOrdering] = useState('newest');
  const [page, setPage] = useState(1);
  const [writeOpen, setWriteOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const listQuery = useQuery({
    queryKey: ['reviews', productSlug, ordering, page],
    queryFn: () => reviewService.forProduct(productSlug, { ordering, page }),
    enabled: Boolean(productSlug),
    placeholderData: keepPreviousData,
  });

  const breakdownQuery = useQuery({
    queryKey: ['rating-breakdown', productSlug],
    queryFn: () => reviewService.ratingBreakdown(productSlug),
    enabled: Boolean(productSlug),
    staleTime: 60_000,
  });

  const eligibility = useQuery({
    queryKey: ['review-can-review', productSlug],
    queryFn: () => reviewService.canReviewGlobal(productSlug),
    enabled: isCustomer,
    staleTime: 60_000,
  });

  const deleteMutation = useMutation({
    mutationFn: (review) => reviewService.remove(review.id),
    onSuccess: () => {
      toast.success('Review deleted.');
      qc.invalidateQueries({ queryKey: ['reviews', productSlug] });
      qc.invalidateQueries({ queryKey: ['rating-breakdown', productSlug] });
      qc.invalidateQueries({ queryKey: ['review-can-review', productSlug] });
    },
    onSettled: () => setDeleting(null),
  });

  const results = listQuery.data?.results || [];
  const pagination = listQuery.data?.pagination;
  const total = pagination?.total_items ?? 0;

  const canWrite = eligibility.data?.can_review === true;

  const handleWriteClick = () => {
    if (!isAuth) {
      toast.error('Please sign in to write a review.');
      return;
    }
    setEditing(null);
    setWriteOpen(true);
  };

  const handleEditClick = (review) => {
    setEditing(review);
    setWriteOpen(true);
  };

  return (
    <section className="space-y-6">
      <RatingBreakdown
        breakdown={breakdownQuery.data?.breakdown}
        avg={breakdownQuery.data?.average}
        total={breakdownQuery.data?.total}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-heading text-sm font-semibold text-text-primary">
            Customer reviews
          </h3>
          <p className="text-[11px] text-text-secondary">
            {listQuery.isLoading
              ? 'Loading reviews…'
              : total > 0
                ? `${total} review${total === 1 ? '' : 's'}`
                : 'None so far.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={ordering}
            onChange={(e) => {
              setOrdering(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-primary shadow-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400"
            aria-label="Sort reviews"
          >
            {ORDERING_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          {(canWrite || !isAuth) && (
            <button
              type="button"
              onClick={handleWriteClick}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-accent-600"
            >
              <Pencil className="h-3.5 w-3.5" />
              Write a review
            </button>
          )}
        </div>
      </div>

      {/* Eligibility hint for authenticated non-eligible users */}
      {isCustomer && eligibility.data && !canWrite && (
        <p className="rounded-md border border-dashed border-border bg-surface-50 px-3 py-2 text-xs text-text-secondary">
          {eligibility.data.reason}
        </p>
      )}

      {/* Reviews */}
      {listQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full" rounded="rounded-2xl" />
          ))}
        </div>
      ) : listQuery.isError ? (
        <EmptyState
          icon={MessageSquare}
          title="Could not load reviews"
          description="Please try again in a moment."
          actionLabel="Retry"
          onAction={() => listQuery.refetch()}
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No reviews yet"
          description="Reviews appear here once customers share their experience."
        />
      ) : (
        <div className="space-y-3">
          {results.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              onEdit={handleEditClick}
              onDelete={setDeleting}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination?.total_pages > 1 && (
        <Pagination pagination={pagination} onPageChange={setPage} />
      )}

      <WriteReviewModal
        open={writeOpen}
        onClose={() => setWriteOpen(false)}
        productSlug={productSlug}
        productName={productName}
        existing={editing}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleteMutation.mutate(deleting)}
        loading={deleteMutation.isPending}
        title="Delete your review?"
        description="This cannot be undone."
        confirmLabel="Delete review"
      />
    </section>
  );
};

export default ReviewsList;