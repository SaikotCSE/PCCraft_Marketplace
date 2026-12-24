// VendorDashboardPage — the vendor's earnings, open work, best sellers and stock.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Banknote,
  CalendarClock,
  PackageCheck,
  Undo2,
  RefreshCcw,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';

import BarList from '@components/charts/BarList';
import TrendChart from '@components/charts/TrendChart';
import ErrorState from '@components/common/ErrorState';
import ProductImage from '@components/products/ProductImage';
import { usePageTitle } from '@/hooks/usePageTitle';
import vendorService from '@services/vendorService';
import { cn } from '@utils/cn';
import { formatPrice } from '@utils/formatters';
import { paths } from '@routes/routePaths';

const RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
];

const shortDate = (date) =>
  new Date(`${date}T00:00`).toLocaleDateString('en-BD', { month: 'short', day: 'numeric' });

// Per-metric theming. Each KPI card gets its own gradient halo so the
// four values read as distinct instead of a row of identical chips.
const KPI_THEMES = {
  earnings: {
    label: 'Total earnings',
    icon: Banknote,
    iconWrap:
      'bg-gradient-to-br from-emerald-400 to-emerald-600 shadow-emerald-500/30',
    ring: 'from-emerald-400/20 via-emerald-400/0',
    valueText: 'text-emerald-700',
  },
  month: {
    label: 'Earned this month',
    icon: CalendarClock,
    iconWrap:
      'bg-gradient-to-br from-accent-400 to-accent-600 shadow-accent-500/30',
    ring: 'from-accent-400/20 via-accent-400/0',
    valueText: 'text-accent-700',
  },
  pending: {
    label: 'Orders to send',
    icon: PackageCheck,
    iconWrap: 'bg-gradient-to-br from-sky-400 to-sky-600 shadow-sky-500/30',
    ring: 'from-sky-400/20 via-sky-400/0',
    valueText: 'text-sky-700',
  },
  returns: {
    label: 'Open returns',
    icon: Undo2,
    iconWrap: 'bg-gradient-to-br from-rose-400 to-rose-600 shadow-rose-500/30',
    ring: 'from-rose-400/20 via-rose-400/0',
    valueText: 'text-rose-700',
  },
};

const NO_ROWS = [];

export default function VendorDashboardPage() {
  usePageTitle('Vendor dashboard · PCCraft');

  const [range, setRange] = useState('30d');
  const summary = useQuery({
    queryKey: ['vendor-dashboard', 'summary'],
    queryFn: async () => {
      const [overview, topProducts, lowStock] = await Promise.all([
        vendorService.dashboardOverview(),
        vendorService.dashboardTopProducts({ limit: 5 }),
        vendorService.dashboardLowStock(),
      ]);
      return { overview, topProducts, lowStock };
    },
  });
  const sales = useQuery({
    queryKey: ['vendor-dashboard', 'sales', range],
    queryFn: async () => {
      const [revenue, categories] = await Promise.all([
        vendorService.dashboardRevenueOverTime({ range }),
        vendorService.dashboardCategoryBreakdown({ range }),
      ]);
      return { revenue, categories };
    },
    placeholderData: keepPreviousData,
  });
  const { overview, topProducts = [], lowStock = [] } = summary.data ?? {};
  const { revenue = NO_ROWS, categories = NO_ROWS } = sales.data ?? {};
  const loading = summary.isPending;
  const refreshing = summary.isFetching || sales.isFetching;
  const refreshAll = () => {
    summary.refetch();
    sales.refetch();
  };

  const chartSummary = useMemo(() => {
    let total = 0;
    let best = null;
    revenue.forEach((day) => {
      total += day.revenue;
      if (day.revenue > (best?.revenue ?? 0)) best = day;
    });
    return { total, best };
  }, [revenue]);

  if (summary.isError || sales.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <ErrorState title="Could not load your dashboard" onRetry={refreshAll} />
      </div>
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Decorative gradient background — fixed to the page content
          area, not the body, so it follows the main column only. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-72 bg-gradient-to-b from-accent-50 via-emerald-50/60 to-transparent"
      />

      <div className="relative z-10">
        {/* ── Hero header ──────────────────────────────────────────── */}
        <header className="relative mb-8 overflow-hidden rounded-2xl border border-white/60 bg-gradient-to-br from-primary-900 via-primary-800 to-primary-700 px-6 py-7 shadow-xl shadow-primary-900/20 sm:px-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(99,102,241,0.35),transparent_55%)]"
          />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h1 className="font-heading text-3xl font-semibold text-white sm:text-[32px]">
                Vendor dashboard
              </h1>
              <p className="mt-2 text-sm text-white/70 sm:text-[15px]">
                What you earned, what needs sending, and what to restock.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={refreshAll}
                disabled={refreshing}
                className="group inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCcw
                  className={`h-4 w-4 transition-transform group-hover:rotate-90 ${
                    refreshing ? 'animate-spin' : ''
                  }`}
                />
                Refresh
              </button>
            </div>
          </div>

          <div className="relative mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <p className="text-xs text-white/70">
              <span className="font-semibold text-white">
                {overview?.active_products ?? 0}
              </span>{' '}
              active products
              <span className="mx-2 text-white/30">·</span>
              <span className="font-semibold text-white">
                {overview?.total_orders ?? 0}
              </span>{' '}
              orders so far
              <span className="mx-2 text-white/30">·</span>
              <span className="font-semibold text-white">
                {overview?.low_stock_products_count ?? 0}
              </span>{' '}
              low on stock
            </p>
            <p className="text-xs text-white/60">
              {refreshing
                ? 'Refreshing…'
                : `Updated ${new Date(summary.dataUpdatedAt).toLocaleTimeString('en-BD', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`}
            </p>
          </div>
        </header>

        {/* ── KPI grid ─────────────────────────────────────────────── */}
        <section
          aria-label="Key performance indicators"
          className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
        >
          <KpiCard
            themeKey="earnings"
            value={formatPrice(overview?.total_revenue_all_time ?? 0)}
            loading={loading}
            delay="pccraft-delay-1"
          />
          <KpiCard
            themeKey="month"
            value={formatPrice(overview?.revenue_this_month ?? 0)}
            loading={loading}
            delay="pccraft-delay-2"
          />
          <KpiCard
            themeKey="pending"
            value={overview?.pending_orders ?? 0}
            loading={loading}
            delay="pccraft-delay-3"
          />
          <KpiCard
            themeKey="returns"
            value={overview?.active_returns ?? 0}
            loading={loading}
            delay="pccraft-delay-4"
          />
        </section>

        {/* ── Revenue + category mix ───────────────────────────────── */}
        <section
          className="mt-8 animate-pccraft-fade-up overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm"
          style={{ animationDelay: '200ms' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-surface-100 px-6 py-5">
            <div>
              <h2 className="font-heading text-lg font-semibold text-text-primary">
                Sales analytics
              </h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Cancelled and refunded items are left out.
              </p>
            </div>

            <div
              role="group"
              aria-label="Time range"
              className="inline-flex overflow-hidden rounded-lg border border-surface-200 bg-surface-50 p-0.5"
            >
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRange(opt.value)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-white text-text-primary shadow-sm ring-1 ring-surface-200'
                        : 'text-text-secondary hover:bg-white/60 hover:text-text-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-0 lg:grid-cols-3">
            {/* Revenue area chart — takes 2 of 3 columns on lg+ */}
            <div className="flex flex-col border-surface-100 lg:col-span-2 lg:border-r">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading text-sm font-semibold text-text-primary">
                      Revenue over time
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Total {formatPrice(chartSummary.total)}
                    {chartSummary.best &&
                      ` · best day ${shortDate(chartSummary.best.date)} with ${formatPrice(chartSummary.best.revenue)}`}
                  </p>
                </div>
              </div>

              <div className={cn('px-6 pb-4 pt-3 transition-opacity', sales.isPlaceholderData && 'opacity-60')}>
                {sales.isPending ? (
                  <ChartSkeleton />
                ) : chartSummary.total === 0 ? (
                  <EmptyChart title="No revenue recorded">
                    Nothing was sold in this window yet. The trend shows up here.
                  </EmptyChart>
                ) : (
                  <TrendChart
                    label="Revenue per day"
                    unit="৳"
                    format={formatPrice}
                    points={revenue.map((day) => ({
                      date: day.date,
                      value: day.revenue,
                      note: `${day.order_count} order${day.order_count === 1 ? '' : 's'}`,
                    }))}
                  />
                )}
              </div>
            </div>

            <div className="flex flex-col border-t border-surface-100 lg:col-span-1 lg:border-t-0">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading text-sm font-semibold text-text-primary">
                      Categories sold
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Revenue per category in the same days.
                  </p>
                </div>
              </div>

              <div className={cn('flex-1 px-6 pb-6 pt-4 transition-opacity', sales.isPlaceholderData && 'opacity-60')}>
                {sales.isPending ? (
                  <ChartSkeleton />
                ) : categories.length === 0 ? (
                  <EmptyChart title="No category sales yet">
                    Which categories sell best shows up here.
                  </EmptyChart>
                ) : (
                  <BarList
                    share
                    limit={8}
                    format={formatPrice}
                    rows={categories.map(({ category_id, name, revenue: value }) => ({
                      key: category_id ?? name,
                      label: name,
                      value: Number(value),
                    }))}
                  />
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ── Bottom row ───────────────────────────────────────────── */}
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section
            className="animate-pccraft-fade-up overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm lg:col-span-2"
            style={{ animationDelay: '300ms' }}
          >
            <div className="flex items-center justify-between border-b border-surface-100 px-6 py-5">
              <div>
                <h2 className="font-heading text-lg font-semibold text-text-primary">
                  Top 5 products
                </h2>
                <p className="mt-0.5 text-xs text-text-secondary">
                  By what they have earned so far.
                </p>
              </div>
            </div>
            <TopProductsTable rows={topProducts} loading={loading} />
          </section>

          <section
            className="animate-pccraft-fade-up overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm"
            style={{ animationDelay: '360ms' }}
          >
            <div className="flex items-center justify-between border-b border-surface-100 px-6 py-5">
              <div>
                <h2 className="font-heading text-lg font-semibold text-text-primary">
                  Low-stock alerts
                </h2>
                <p className="mt-0.5 text-xs text-text-secondary">
                  Restock before they run out.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${
                  lowStock.length > 0
                    ? 'bg-warning/10 text-warning-700 ring-warning/30'
                    : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                }`}
              >
                {lowStock.length > 0 ? (
                  <AlertTriangle className="h-3 w-3" />
                ) : (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                {lowStock.length}{' '}
                product
                {lowStock.length === 1
                  ? ''
                  : 's'}
              </span>
            </div>
            <LowStockList rows={lowStock} loading={loading} />
          </section>
        </div>
      </div>
    </div>
  );
}

// ─── KPI card ────────────────────────────────────────────────────────
function KpiCard({ themeKey, value, loading, delay }) {
  const theme = KPI_THEMES[themeKey];
  const Icon = theme.icon;
  return (
    <div
      className={`group relative animate-pccraft-fade-up overflow-hidden rounded-2xl border border-surface-200 bg-white p-4 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg sm:p-5 ${delay}`}
    >
      {/* Soft tinted halo behind the icon, themed per metric */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gradient-to-br ${theme.ring} to-transparent blur-2xl transition-opacity duration-500 group-hover:opacity-100 opacity-70`}
      />

      <div className="relative flex items-start justify-between">
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-lg ${theme.iconWrap}`}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>

      <div className="relative mt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-text-secondary">
          {theme.label}
        </p>
        <p
          className={`mt-1 whitespace-nowrap font-heading text-lg font-semibold sm:text-[26px] leading-tight ${
            loading ? 'text-text-secondary' : theme.valueText
          }`}
        >
          {loading ? (
            <span className="inline-block h-8 w-24 animate-pccraft-shimmer rounded-md bg-surface-200 align-middle" />
          ) : (
            value
          )}
        </p>
      </div>
    </div>
  );
}

// ─── Top products list ───────────────────────────────────────────────
function TopProductsTable({ rows, loading }) {
  if (loading) {
    return (
      <ul className="divide-y divide-surface-100">
        {Array.from({ length: 4 }).map((_, idx) => (
          <li key={idx} className="flex items-center gap-3 px-6 py-4">
            <div className="h-10 w-10 animate-pccraft-shimmer rounded-lg bg-surface-200" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-2/3 animate-pccraft-shimmer rounded bg-surface-200" />
              <div className="h-2 w-1/3 animate-pccraft-shimmer rounded bg-surface-200" />
            </div>
            <div className="h-4 w-16 animate-pccraft-shimmer rounded bg-surface-200" />
          </li>
        ))}
      </ul>
    );
  }
  if (!rows || rows.length === 0) {
    return (
      <div className="px-6 py-10 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-100 text-text-secondary">
          <PackageCheck className="h-5 w-5" />
        </div>
        <p className="mt-3 text-sm font-medium text-text-primary">
          No sales yet
        </p>
        <p className="mt-1 text-xs text-text-secondary">
          Once orders come in, your best-sellers will appear here.
        </p>
      </div>
    );
  }
  // Cap revenue for the inline progress bar so the leaderboard reads as
  // relative performance rather than absolute numbers.
  const maxRevenue = Math.max(...rows.map((r) => Number(r.revenue) || 0), 1);

  return (
    <ul className="divide-y divide-surface-100">
      {rows.map((row, idx) => {
        const pct = Math.min(
          100,
          Math.round((Number(row.revenue || 0) / maxRevenue) * 100),
        );
        return (
          <li
            key={row.product_id}
            className="group relative animate-pccraft-slide-in px-6 py-4 transition hover:bg-surface-50"
            style={{ animationDelay: `${idx * 60}ms` }}
          >
            <div className="flex items-center gap-4">
              {/* Rank chip */}
              <span
                className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-xs font-bold ring-1 ${rankClasses(
                  idx,
                )}`}
              >
                #{idx + 1}
              </span>

              {/* Avatar */}
              <ProductImage
                src={row.primary_image}
                className="h-11 w-11 flex-shrink-0 rounded-lg object-cover ring-1 ring-surface-200"
              />

              {/* Title + meta + bar */}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 text-sm font-semibold text-text-primary">
                  {row.name}
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-accent-500 to-emerald-500 transition-all duration-700"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-text-secondary">
                    {row.total_sold} sold
                  </span>
                </div>
              </div>

              {/* Revenue + stock */}
              <div className="text-right">
                <p className="font-heading text-sm font-semibold text-text-primary">
                  {formatPrice(row.revenue)}
                </p>
                <p className="mt-0.5 text-[11px] text-text-secondary">
                  Stock {row.current_stock}
                </p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// Subtle per-rank color coding so the top three positions read
// instantly as gold/silver/bronze.
function rankClasses(idx) {
  if (idx === 0) return 'bg-amber-50 text-amber-700 ring-amber-200';
  if (idx === 1) return 'bg-slate-100 text-slate-700 ring-slate-200';
  if (idx === 2) return 'bg-orange-50 text-orange-700 ring-orange-200';
  return 'bg-surface-50 text-text-secondary ring-surface-200';
}

// ─── Low-stock list ───────────────────────────────────────────────────
function LowStockList({ rows, loading }) {
  if (loading) {
    return (
      <ul className="divide-y divide-surface-100">
        {Array.from({ length: 3 }).map((_, idx) => (
          <li key={idx} className="flex items-center gap-3 px-6 py-4">
            <div className="flex-1 space-y-2">
              <div className="h-3 w-2/3 animate-pccraft-shimmer rounded bg-surface-200" />
              <div className="h-2 w-1/2 animate-pccraft-shimmer rounded bg-surface-200" />
            </div>
            <div className="h-7 w-20 animate-pccraft-shimmer rounded-md bg-surface-200" />
          </li>
        ))}
      </ul>
    );
  }
  if (!rows || rows.length === 0) {
    return (
      <div className="px-6 py-10 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          <CheckCircle2 className="h-5 w-5" />
        </div>
        <p className="mt-3 text-sm font-medium text-text-primary">
          All stocked up
        </p>
        <p className="mt-1 text-xs text-text-secondary">
          Nothing below your threshold right now.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-surface-100">
      {rows.map((row, idx) => {
        const stock = Number(row.stock_quantity || 0);
        const threshold = Math.max(Number(row.low_stock_threshold || 1), 1);
        const ratio = Math.min(100, Math.round((stock / threshold) * 100));
        const severity =
          ratio <= 25
            ? {
                bar: 'bg-gradient-to-r from-rose-500 to-rose-400',
                chip: 'bg-rose-50 text-rose-700 ring-rose-200',
                label: 'Critical',
              }
            : ratio <= 60
              ? {
                  bar: 'bg-gradient-to-r from-warning to-amber-300',
                  chip: 'bg-warning/10 text-warning-700 ring-warning/30',
                  label: 'Low',
                }
              : {
                  bar: 'bg-gradient-to-r from-emerald-500 to-emerald-300',
                  chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
                  label: 'Watch',
                };
        return (
          <li
            key={row.product_id}
            className="group relative animate-pccraft-slide-in px-6 py-4 transition hover:bg-surface-50"
            style={{ animationDelay: `${idx * 60}ms` }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-text-primary">
                    {row.name}
                  </p>
                  <span
                    className={`hidden rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 sm:inline-flex ${severity.chip}`}
                  >
                    {severity.label}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-text-secondary">
                  {row.stock_quantity} in stock · threshold{' '}
                  {row.low_stock_threshold}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-100">
                  <div
                    className={`h-full ${severity.bar} transition-all duration-700`}
                    style={{ width: `${Math.max(ratio, 6)}%` }}
                  />
                </div>
              </div>
              <Link
                to={paths.vendorProductEdit(row.slug)}
                className="inline-flex items-center gap-1 rounded-md border border-surface-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-text-primary shadow-sm transition hover:border-accent-300 hover:bg-accent-50 hover:text-accent-700"
              >
                Update stock
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ─── While a chart loads, and when it has nothing to show ─────────────
const ChartSkeleton = () => (
  <div className="h-60 animate-pccraft-shimmer rounded-xl bg-surface-100" />
);

const EmptyChart = ({ title, children }) => (
  <div className="flex h-60 flex-col items-center justify-center text-center text-sm text-text-secondary">
    <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-accent-50 text-accent-600">
      <Banknote className="h-5 w-5" aria-hidden="true" />
    </div>
    <p className="font-medium text-text-primary">{title}</p>
    <p className="mt-1 max-w-56 text-xs">{children}</p>
  </div>
);
