// RatingBreakdown — horizontal bar chart of star distribution.
//
// Pure CSS, no chart library. Used inside the Reviews tab on
// ProductDetailPage; the vendor and admin pages don't render this.
//
// Props come from GET /products/<slug>/rating-breakdown/:
//   breakdown  -- how many reviews gave each number of stars: { "1": 0, … "5": 3 }
//   avg        -- average rating
//   total      -- number of reviews
import StarRating from './StarRating';
import { cn } from '@/utils/cn';

const RatingBreakdown = ({ breakdown = {}, avg = 0, total = 0, className = '' }) => {
  return (
    <div
      className={cn(
        'rounded-2xl border border-border bg-surface p-5 shadow-sm',
        className,
      )}
    >
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-8">
        <div className="flex flex-col items-center sm:items-start">
          <div className="text-5xl font-bold leading-none text-text-primary">
            {total > 0 ? avg.toFixed(1) : '—'}
          </div>
          <StarRating value={avg} size="md" readOnly ariaLabel={`Average rating ${avg.toFixed(1)} of 5`} />
          <p className="mt-2 text-xs text-text-secondary">
            Based on {total} review{total === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex-1 space-y-2">
          {[5, 4, 3, 2, 1].map((star) => {
            const count = breakdown[star] ?? 0;
            const pct = total > 0 ? (count / total) * 100 : 0;
            return (
              <div key={star} className="flex items-center gap-2 text-xs">
                <span className="w-6 text-right font-medium text-text-secondary">
                  {star}★
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-200">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{ width: `${pct}%` }}
                    aria-hidden="true"
                  />
                </div>
                <span className="w-12 text-text-secondary">{pct.toFixed(0)}%</span>
                <span className="w-10 text-right text-text-secondary">
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default RatingBreakdown;