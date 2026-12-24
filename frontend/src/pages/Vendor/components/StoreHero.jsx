// StoreHero — banner, logo, name and key figures of the signed-in vendor's store.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, ExternalLink, ShieldCheck, ShoppingBag, Star, Store } from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import { paths } from '@routes/routePaths';
import { formatDate } from '@utils/formatters';

import { APPLICATION_STATUS, TONE_CLASSES } from './applicationStatus';

export default function StoreHero() {
  // /auth/profile/ merges the store's fields into the user.
  const meta = useAuthStore((s) => s.user);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const { vendor_status: status } = meta;
  const { icon: StatusPillIcon, tone, pill } = APPLICATION_STATUS[status];
  const publicHref = status === 'APPROVED' ? paths.vendorPublic(meta.store_slug) : null;
  return (
    <section className="relative overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm">
      <div className="relative h-40 w-full bg-gradient-to-br from-accent-500/15 via-accent-500/5 to-surface-100 sm:h-48">
        {meta.store_banner ? (
          <img
            src={meta.store_banner}
            alt={`${meta.store_name || 'Store'} banner`}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-black/0 to-black/0" />

        <div className="absolute bottom-0 left-5 z-10 translate-y-1/2 sm:left-7">
          <div className="flex h-24 w-24 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg ring-1 ring-surface-200 sm:h-28 sm:w-28">
            {meta.store_logo ? (
              <img
                src={meta.store_logo}
                alt={`${meta.store_name || 'Store'} logo`}
                className="h-full w-full object-cover"
              />
            ) : (
              <Store className="h-10 w-10 text-text-secondary" aria-hidden="true" />
            )}
          </div>
        </div>
      </div>

      <div className="px-5 pb-6 pt-16 sm:px-7 sm:pb-7 sm:pl-44 sm:pt-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold text-text-primary sm:text-3xl">
              {meta.store_name || meta.business_name || 'Your store'}
            </h1>
            {publicHref && (
              <Link
                to={publicHref}
                className="mt-1 inline-flex items-center gap-1 text-sm text-text-secondary hover:text-accent-500"
              >
                <span className="truncate">{publicHref}</span>
                <ExternalLink className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              </Link>
            )}
          </div>

          <span
            className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${TONE_CLASSES[tone]}`}
          >
            <StatusPillIcon className="h-3.5 w-3.5" />
            {pill}
          </span>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            icon={Star}
            label="Rating"
            value={
              <span className="flex items-baseline gap-1">
                {Number(meta.average_rating || 0).toFixed(2)}
                <span className="text-xs font-normal text-text-secondary">
                  ({meta.total_reviews || 0})
                </span>
              </span>
            }
          />
          <StatTile
            icon={ShoppingBag}
            label="Sold"
            value={`${Number(meta.units_sold || 0).toLocaleString()} units`}
          />
          <StatTile icon={Calendar} label="Joined" value={formatDate(meta.created_at) || '—'} />
          <StatTile icon={ShieldCheck} label="Documents" value={pill} />
        </dl>
      </div>
    </section>
  );
}

function StatTile({ icon: Icon, label, value }) {
  return (
    <div className="rounded-lg border border-surface-200 bg-surface-50 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold text-text-primary">{value}</dd>
    </div>
  );
}
