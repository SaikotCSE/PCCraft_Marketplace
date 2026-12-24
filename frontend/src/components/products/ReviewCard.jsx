// ReviewCard — single review with vendor reply, helpful vote, images.
//
// Spec §2.7 Module 6:
//   - avatar (initials fallback), display name, "Verified Purchase" green badge
//   - star display, date (relative), full date in title attribute
//   - body with 3-line clamp + "Read more"
//   - up to 4 image thumbnails, click → enlarge via Modal
//   - "Helpful (N)" button, optimistic toggle, accent ring when active
//   - vendor reply block with store logo + name, replied_at, "(edited)"
//   - Edit / Delete only visible to author
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  ThumbsUp,
  Trash2,
  Pencil,
  MessageSquare,
} from 'lucide-react';
import toast from 'react-hot-toast';

import StarRating from './StarRating';
import Modal from '@/components/common/Modal';
import { useAuthStore } from '@/context/useAuthStore';
import { reviewService } from '@/services/reviewService';
import { cn } from '@/utils/cn';
import { formatDate, initialsOf } from '@/utils/formatters';

/** Relative date: "2 days ago", "5 minutes ago", "just now". */
function relativeTime(iso) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diff = Math.max(0, now - then) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) {
    const n = Math.floor(diff / 60);
    return `${n} minute${n === 1 ? '' : 's'} ago`;
  }
  if (diff < 86400) {
    const n = Math.floor(diff / 3600);
    return `${n} hour${n === 1 ? '' : 's'} ago`;
  }
  if (diff < 86400 * 30) {
    const n = Math.floor(diff / 86400);
    return `${n} day${n === 1 ? '' : 's'} ago`;
  }
  return formatDate(iso);
}

const ReviewCard = ({
  review,
  onEdit,
  onDelete,
  className = '',
}) => {
  const qc = useQueryClient();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  const meId = useAuthStore((s) => s.user?.id);

  const [expanded, setExpanded] = useState(false);
  const [zoomedImage, setZoomedImage] = useState(null);

  // Local optimistic state for helpful vote so the button reflects
  // the next server value immediately.
  const [optimistic, setOptimistic] = useState({
    is_helpful_by_me: Boolean(review.is_helpful_by_me),
    helpful_count: Number(review.helpful_count || 0),
  });

  // Whoever wrote it can change it.
  const isAuthor = isAuth && review.user.id === meId;

  const helpfulMutation = useMutation({
    mutationFn: () => reviewService.toggleHelpful(review.id),
    onMutate: () => {
      // Optimistic flip.
      setOptimistic((prev) => ({
        is_helpful_by_me: !prev.is_helpful_by_me,
        helpful_count: prev.helpful_count + (prev.is_helpful_by_me ? -1 : 1),
      }));
    },
    onError: () => {
      // Revert.
      setOptimistic((prev) => ({
        is_helpful_by_me: !prev.is_helpful_by_me,
        helpful_count: prev.helpful_count + (prev.is_helpful_by_me ? -1 : 1),
      }));
    },
    onSuccess: (data) => {
      // Server has the truth — sync.
      if (data) {
        setOptimistic({
          is_helpful_by_me: Boolean(data.helpful),
          helpful_count: Number(data.count || 0),
        });
      }
      // Invalidate any open list so other cards re-render in step.
      qc.invalidateQueries({ queryKey: ['reviews'] });
    },
  });

  const handleHelpful = () => {
    if (!isAuth) {
      toast.error('Please sign in to mark reviews helpful.');
      return;
    }
    helpfulMutation.mutate();
  };

  return (
    <article
      className={cn(
        'rounded-lg border border-border bg-surface p-3 shadow-sm sm:p-4',
        className,
      )}
    >
      <header className="flex items-start gap-2.5">
        {review.user?.avatar && !avatarFailed ? (
          <img
            src={review.user.avatar}
            alt=""
            className="h-8 w-8 shrink-0 rounded-full bg-surface-200 object-cover"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span
            aria-hidden="true"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-100 text-xs font-bold text-accent-700"
          >
            {initialsOf(review.user?.full_name) || 'C'}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-text-primary">
              {review.user?.full_name || 'Customer'}
            </span>
            {review.is_verified_purchase && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                Verified Purchase
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <StarRating value={Number(review.rating || 0)} size="sm" readOnly />
            <span
              className="text-[11px] text-text-secondary"
              title={formatDate(review.created_at)}
            >
              {relativeTime(review.created_at)}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isAuthor && (
            <>
              {onEdit && (
                <button
                  type="button"
                  onClick={() => onEdit(review)}
                  className="rounded p-1.5 text-text-secondary hover:bg-surface-100 hover:text-accent-500"
                  aria-label="Edit your review"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(review)}
                  className="rounded p-1.5 text-text-secondary hover:bg-surface-100 hover:text-danger-700"
                  aria-label="Delete your review"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {review.title && (
        <h4 className="mt-2 text-xs font-semibold text-text-primary">{review.title}</h4>
      )}

      <p
        className={cn(
          'mt-1.5 text-xs leading-relaxed text-text-primary',
          !expanded && 'line-clamp-3',
        )}
      >
        {review.body}
      </p>
      {review.body && review.body.length > 200 && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="mt-0.5 text-[11px] font-medium text-accent-500 hover:underline"
        >
          {expanded ? 'Read less' : 'Read more'}
        </button>
      )}

      {/* Images */}
      {Array.isArray(review.images) && review.images.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {review.images.slice(0, 4).map((img) => (
            <li key={img.id}>
              <button
                type="button"
                onClick={() => setZoomedImage(img)}
                className="block h-14 w-14 overflow-hidden rounded-md border border-border bg-surface-200 transition hover:opacity-80"
                aria-label="View larger image"
              >
                <img
                  src={img.image}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <VendorReplyBlock reply={review} />

      <footer className="mt-4 flex items-center gap-2 border-t border-border pt-3">
        <button
          type="button"
          onClick={handleHelpful}
          disabled={helpfulMutation.isPending}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
            optimistic.is_helpful_by_me
              ? 'border-accent-500 bg-accent-50 text-accent-700 ring-1 ring-accent-500'
              : 'border-border bg-surface text-text-secondary hover:border-accent-400 hover:text-accent-500',
          )}
          aria-pressed={optimistic.is_helpful_by_me}
        >
          <ThumbsUp
            className={cn(
              'h-3.5 w-3.5',
              optimistic.is_helpful_by_me && 'fill-accent-500 text-accent-500',
            )}
            aria-hidden="true"
          />
          Helpful ({optimistic.helpful_count})
        </button>
      </footer>

      <Modal
        open={Boolean(zoomedImage)}
        onClose={() => setZoomedImage(null)}
        size="lg"
        title="Review image"
      >
        {zoomedImage && (
          <img
            src={zoomedImage.image}
            alt={`Photo from ${review.user.full_name}`}
            className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
          />
        )}
      </Modal>
    </article>
  );
};

/** The vendor's answer to a review, if there is one. */
export const VendorReplyBlock = ({ reply }) => {
  if (!reply.vendor_reply) return null;
  return (
    <aside className="mt-4 rounded-xl border border-accent-200 bg-accent-50 p-4">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-3.5 w-3.5 text-primary-700" aria-hidden="true" />
        <span className="text-xs font-semibold uppercase tracking-wide text-primary-700">
          The vendor replied
        </span>
      </div>
      <p className="mt-2 whitespace-pre-line text-sm text-text-primary">
        {reply.vendor_reply}
      </p>
      <p
        className="mt-2 text-xs text-text-secondary"
        title={formatDate(reply.vendor_replied_at)}
      >
        {formatDate(reply.vendor_replied_at)}
        {reply.vendor_reply_edited_at && (
          <span className="ml-1 italic text-text-secondary">(edited)</span>
        )}
      </p>
    </aside>
  );
};

export default ReviewCard;