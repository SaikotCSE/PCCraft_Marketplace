// VendorDashboardPage — vendor analytics home (Module 10).
//
// Data sources (unchanged from spec):
//   • GET /api/v1/vendor/dashboard/overview/        → KPI bundle
//   • GET /api/v1/vendor/dashboard/revenue-over-time/?range=7d|30d|90d
//   • GET /api/v1/vendor/dashboard/top-products/?limit=5
//   • GET /api/v1/vendor/dashboard/low-stock/
//
// This pass upgrades the visual presentation while preserving every
// behavioural contract from the previous version:
//   - Same four endpoints, same loading/error states, same refresh
//   - Same range selector semantics (7d / 30d / 90d)
//   - Same deep-link to "Update stock" on each low-stock row
//
// Visual upgrade:
//   1. Gradient hero header with live pulse indicator
//   2. Per-metric tinted KPI cards (emerald / sky / indigo / rose)
//      with soft glow shadow and hover lift
//   3. Recharts area chart with gradient fill, custom tooltip, and
//      emerald→indigo dual-stop line
//   4. Top-products list with rank chips, hover micro-bar, and
//      revealed skeleton during load
//   5. Low-stock list with severity bars and warning accents
//   6. Skeleton loaders for every panel
//   7. Staggered fade-up entrance using `animate-pccraft-fade-up`
//
// Tokens come exclusively from globals.css; no new colors introduced.

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Banknote,
  CalendarClock,
  PackageCheck,
  Undo2,
  Image as ImageIcon,
  RefreshCcw,
  ExternalLink,
  Sparkles,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  PieChart as PieIcon,
} from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import vendorService from '@services/vendorService';
import { formatPrice } from '@utils/formatters';
import { paths } from '@routes/routePaths';

const RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
];

const CHART_TICK_FORMATTER = (value) =>
  value >= 1000 ? `${(value / 1000).toFixed(0)}k` : String(value);

const CHART_DATE_FORMATTER = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-BD', { month: 'short', day: 'numeric' });
};

// Pie palette — mirrors the indigo / emerald / sky family used elsewhere
// in the dashboard so the chart visually belongs to the same surface.
const CATEGORY_PALETTE = [
  '#6366F1', // indigo-500  (accent)
  '#10B981', // emerald-500
  '#0EA5E9', // sky-500
  '#F59E0B', // amber-500
  '#EC4899', // pink-500
  '#8B5CF6', // violet-500
  '#14B8A6', // teal-500
  '#F43F5E', // rose-500
];

// Per-metric theming. Each KPI card gets its own gradient halo so the
// four values read as distinct instead of a row of identical chips.
const KPI_THEMES = {
  earnings: {
    label: 'Total earnings',
    icon: Banknote,
    accent: 'emerald',
    iconWrap:
      'bg-gradient-to-br from-emerald-400 to-emerald-600 shadow-emerald-500/30',
    ring: 'from-emerald-400/20 via-emerald-400/0',
    valueText: 'text-emerald-700',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  month: {
    label: 'This month revenue',
    icon: CalendarClock,
    accent: 'indigo',
    iconWrap:
      'bg-gradient-to-br from-accent-400 to-accent-600 shadow-accent-500/30',
    ring: 'from-accent-400/20 via-accent-400/0',
    valueText: 'text-accent-700',
    badge: 'bg-accent-50 text-accent-700 ring-accent-200',
  },
  pending: {
    label: 'Pending orders',
    icon: PackageCheck,
    accent: 'sky',
    iconWrap: 'bg-gradient-to-br from-sky-400 to-sky-600 shadow-sky-500/30',
    ring: 'from-sky-400/20 via-sky-400/0',
    valueText: 'text-sky-700',
    badge: 'bg-sky-50 text-sky-700 ring-sky-200',
  },
  returns: {
    label: 'Active returns',
    icon: Undo2,
    accent: 'rose',
    iconWrap: 'bg-gradient-to-br from-rose-400 to-rose-600 shadow-rose-500/30',
    ring: 'from-rose-400/20 via-rose-400/0',
    valueText: 'text-rose-700',
    badge: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
};

export default function VendorDashboardPage() {
  usePageTitle('Vendor dashboard · PCCraft');

  const [overview, setOverview] = useState(null);
  const [revenue, setRevenue] = useState([]);
  const [categories, setCategories] = useState([]);
  const [topProducts, setTopProducts] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [range, setRange] = useState('30d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastRefreshed, setLastRefreshed] = useState(null);

  // Re-fetch revenue series whenever the range changes. The other three
  // endpoints are range-independent so they only load once.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [ov, rv, cat, top, low] = await Promise.all([
          vendorService.dashboardOverview(),
          vendorService.dashboardRevenueOverTime({ range }),
          vendorService.dashboardCategoryBreakdown({ range }),
          vendorService.dashboardTopProducts({ limit: 5 }),
          vendorService.dashboardLowStock(),
        ]);
        if (cancelled) return;
        setOverview(ov);
        setRevenue(Array.isArray(rv) ? rv : []);
        setCategories(Array.isArray(cat) ? cat : []);
        setTopProducts(Array.isArray(top) ? top : []);
        setLowStock(Array.isArray(low) ? low : []);
        setLastRefreshed(new Date());
      } catch (err) {
        if (cancelled) return;
        const message =
          err.response?.data?.error?.message ||
          err.message ||
          'Could not load dashboard data.';
        setError(message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [range]);

  const refreshAll = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      vendorService.dashboardOverview(),
      vendorService.dashboardRevenueOverTime({ range }),
      vendorService.dashboardCategoryBreakdown({ range }),
      vendorService.dashboardTopProducts({ limit: 5 }),
      vendorService.dashboardLowStock(),
    ])
      .then(([ov, rv, cat, top, low]) => {
        setOverview(ov);
        setRevenue(Array.isArray(rv) ? rv : []);
        setCategories(Array.isArray(cat) ? cat : []);
        setTopProducts(Array.isArray(top) ? top : []);
        setLowStock(Array.isArray(low) ? low : []);
        setLastRefreshed(new Date());
      })
      .catch((err) => {
        const message =
          err.response?.data?.error?.message ||
          err.message ||
          'Could not load dashboard data.';
        setError(message);
      })
      .finally(() => setLoading(false));
  };

  // Derived chart summary so the header can show "live" deltas without
  // re-fetching anything new.
  const chartSummary = useMemo(() => {
    if (!revenue || revenue.length < 2) {
      return { total: 0, delta: 0, peak: 0, peakLabel: '—' };
    }
    const total = revenue.reduce(
      (acc, point) => acc + Number(point.revenue || 0),
      0,
    );
    const half = Math.floor(revenue.length / 2);
    const prev = revenue
      .slice(0, half)
      .reduce((acc, point) => acc + Number(point.revenue || 0), 0);
    const curr = revenue
      .slice(half)
      .reduce((acc, point) => acc + Number(point.revenue || 0), 0);
    const delta = prev === 0 ? null : ((curr - prev) / prev) * 100;
    let peak = 0;
    let peakLabel = '—';
    revenue.forEach((point) => {
      const v = Number(point.revenue || 0);
      if (v > peak) {
        peak = v;
        peakLabel = CHART_DATE_FORMATTER(point.date);
      }
    });
    return { total, delta, peak, peakLabel };
  }, [revenue]);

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
        <header className="mb-8 overflow-hidden rounded-2xl border border-white/60 bg-gradient-to-br from-primary-900 via-primary-800 to-primary-700 px-6 py-7 shadow-xl shadow-primary-900/20 sm:px-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(99,102,241,0.35),transparent_55%)]"
          />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white/80 ring-1 ring-white/20 backdrop-blur">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-pccraft-pulse-dot rounded-full bg-emerald-400" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300" />
                </span>
                Live store overview
              </div>
              <h1 className="font-heading text-3xl font-semibold text-white sm:text-[32px]">
                Vendor dashboard
              </h1>
              <p className="mt-2 text-sm text-white/70 sm:text-[15px]">
                Real-time earnings, orders, and inventory health for your
                store. Numbers refresh from the server on demand.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={refreshAll}
                disabled={loading}
                className="group inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCcw
                  className={`h-4 w-4 transition-transform group-hover:rotate-90 ${
                    loading ? 'animate-spin' : ''
                  }`}
                />
                Refresh
              </button>
            </div>
          </div>

          {/* Hero summary — kept deliberately distinct from the KPI
              grid below. Shows catalog breadth and a live "last
              refreshed" timestamp that the KPI cards do not surface. */}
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
              lifetime orders
              <span className="mx-2 text-white/30">·</span>
              <span className="font-semibold text-white">
                {overview?.low_stock_products_count ?? 0}
              </span>{' '}
              on restock watchlist
            </p>
            <p className="inline-flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/50">
              <span className="relative flex h-1.5 w-1.5">
                <span
                  className={`absolute inline-flex h-full w-full rounded-full bg-emerald-400 ${
                    loading ? 'animate-pccraft-pulse-dot' : 'opacity-60'
                  }`}
                />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-300" />
              </span>
              {loading
                ? 'Refreshing…'
                : lastRefreshed
                  ? `Updated ${lastRefreshed.toLocaleTimeString('en-BD', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Awaiting first sync'}
            </p>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* ── KPI grid ─────────────────────────────────────────────── */}
        <section
          aria-label="Key performance indicators"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <KpiCard
            themeKey="earnings"
            icon={KPI_THEMES.earnings.icon}
            value={formatPrice(overview?.total_revenue_all_time ?? 0)}
            loading={loading}
            delay="pccraft-delay-1"
          />
          <KpiCard
            themeKey="month"
            icon={KPI_THEMES.month.icon}
            value={formatPrice(overview?.revenue_this_month ?? 0)}
            loading={loading}
            delay="pccraft-delay-2"
          />
          <KpiCard
            themeKey="pending"
            icon={KPI_THEMES.pending.icon}
            value={overview?.pending_orders ?? 0}
            loading={loading}
            delay="pccraft-delay-3"
          />
          <KpiCard
            themeKey="returns"
            icon={KPI_THEMES.returns.icon}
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
                Revenue trend and category mix over the selected window.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Time range"
              className="inline-flex overflow-hidden rounded-lg border border-surface-200 bg-surface-50 p-0.5"
            >
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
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
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      <TrendingUp className="h-3 w-3" />
                      {chartSummary.delta === null
                        ? 'No prior data'
                        : `${chartSummary.delta >= 0 ? '+' : ''}${chartSummary.delta.toFixed(1)}%`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Total {formatPrice(chartSummary.total)} · peak{' '}
                    {formatPrice(chartSummary.peak)} on {chartSummary.peakLabel}
                  </p>
                </div>
              </div>

              <div className="h-72 w-full px-2 pb-4 pt-2">
                {loading && revenue.length === 0 ? (
                  <ChartSkeleton />
                ) : revenue.length === 0 ? (
                  <EmptyChart />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={revenue}
                      margin={{ top: 12, right: 24, left: 8, bottom: 8 }}
                    >
                      <defs>
                        <linearGradient
                          id="revenueFill"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.35} />
                          <stop
                            offset="60%"
                            stopColor="#10b981"
                            stopOpacity={0.08}
                          />
                          <stop
                            offset="100%"
                            stopColor="#10b981"
                            stopOpacity={0}
                          />
                        </linearGradient>
                        <linearGradient
                          id="revenueStroke"
                          x1="0"
                          y1="0"
                          x2="1"
                          y2="0"
                        >
                          <stop offset="0%" stopColor="#6366F1" />
                          <stop offset="100%" stopColor="#10B981" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={CHART_DATE_FORMATTER}
                        stroke="#94a3b8"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tickFormatter={CHART_TICK_FORMATTER}
                        stroke="#94a3b8"
                        fontSize={11}
                        width={48}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        cursor={{ stroke: '#6366F1', strokeWidth: 1, strokeDasharray: '4 4' }}
                        content={<RevenueTooltip />}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="url(#revenueStroke)"
                        strokeWidth={2.5}
                        fill="url(#revenueFill)"
                        activeDot={{
                          r: 5,
                          stroke: '#fff',
                          strokeWidth: 2,
                          fill: '#10B981',
                        }}
                        isAnimationActive
                        animationDuration={650}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Category pie — single column on lg+ */}
            <div className="flex flex-col border-t border-surface-100 lg:col-span-1 lg:border-t-0">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading text-sm font-semibold text-text-primary">
                      Categories sold
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-semibold text-accent-700 ring-1 ring-accent-200">
                      <PieIcon className="h-3 w-3" />
                      {categories.length} slice{categories.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Revenue share by category.
                  </p>
                </div>
              </div>

              <div className="flex-1 px-4 pb-5 pt-2">
                <CategoryPie data={categories} loading={loading} />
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
                  Best sellers across the selected window.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-2.5 py-1 text-[11px] font-semibold text-accent-700 ring-1 ring-accent-200">
                <Sparkles className="h-3 w-3" />
                Leaderboard
              </span>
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
                  (overview?.low_stock_products_count ?? lowStock.length) > 0
                    ? 'bg-warning/10 text-warning ring-warning/30'
                    : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                }`}
              >
                {(overview?.low_stock_products_count ?? lowStock.length) > 0 ? (
                  <AlertTriangle className="h-3 w-3" />
                ) : (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                {overview?.low_stock_products_count ?? lowStock.length}{' '}
                product
                {(overview?.low_stock_products_count ?? lowStock.length) === 1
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
function KpiCard({ themeKey, icon: Icon, value, loading, delay }) {
  const theme = KPI_THEMES[themeKey];
  return (
    <div
      className={`group relative animate-pccraft-fade-up overflow-hidden rounded-2xl border border-surface-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg ${delay}`}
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
        <span
          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ${theme.badge}`}
        >
          Live
        </span>
      </div>

      <div className="relative mt-4">
        <p className="text-xs font-medium uppercase tracking-wider text-text-secondary">
          {theme.label}
        </p>
        <p
          className={`mt-1 font-heading text-[26px] font-semibold leading-tight ${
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

// ─── Custom chart tooltip ───────────────────────────────────────────
function RevenueTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const value = payload[0]?.value ?? 0;
  const date = label ? new Date(label).toLocaleDateString('en-BD', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }) : '';
  return (
    <div className="rounded-xl border border-surface-200 bg-white px-3 py-2 shadow-lg">
      <p className="text-[11px] font-medium uppercase tracking-wider text-text-secondary">
        {date}
      </p>
      <p className="mt-0.5 font-heading text-sm font-semibold text-text-primary">
        {formatPrice(value)}
      </p>
    </div>
  );
}

// ─── Category pie chart ──────────────────────────────────────────────
function CategoryPie({ data, loading }) {
  // Sorted is preserved server-side; we just attach a fill colour.
  const slices = (data || []).slice(0, 8).map((d, i) => ({
    ...d,
    color: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length],
  }));

  if (loading && slices.length === 0) {
    return (
      <div className="flex h-72 flex-col items-center justify-center gap-3">
        <div className="h-32 w-32 animate-pccraft-shimmer rounded-full bg-surface-200" />
        <div className="h-3 w-32 animate-pccraft-shimmer rounded bg-surface-200" />
      </div>
    );
  }

  if (slices.length === 0) {
    return (
      <div className="flex h-72 flex-col items-center justify-center text-sm text-text-secondary">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent-50 text-accent-600">
          <PieIcon className="h-5 w-5" />
        </div>
        <p className="font-medium text-text-primary">No category sales yet</p>
        <p className="mt-1 max-w-[14rem] text-center text-xs">
          Sell across more categories and the breakdown will appear here.
        </p>
      </div>
    );
  }

  const totalRevenue = slices.reduce((acc, s) => acc + Number(s.revenue || 0), 0);

  return (
    <div className="flex h-72 flex-col">
      <div className="relative flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              {slices.map((s) => (
                <linearGradient
                  key={`grad-${s.category_id ?? s.name}`}
                  id={`grad-${s.category_id ?? s.name}`}
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="1"
                >
                  <stop offset="0%" stopColor={s.color} stopOpacity={1} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0.65} />
                </linearGradient>
              ))}
            </defs>
            <Tooltip content={<PieTooltip />} />
            <Pie
              data={slices}
              dataKey="revenue"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius="58%"
              outerRadius="88%"
              paddingAngle={2}
              stroke="#fff"
              strokeWidth={2}
              isAnimationActive
              animationDuration={650}
            >
              {slices.map((s) => (
                <Cell
                  key={s.category_id ?? s.name}
                  fill={`url(#grad-${s.category_id ?? s.name})`}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>

        {/* Center label */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
            Revenue
          </span>
          <span className="mt-0.5 font-heading text-lg font-semibold text-text-primary">
            {formatPrice(totalRevenue)}
          </span>
        </div>
      </div>

      <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {slices.map((s) => (
          <li
            key={s.category_id ?? s.name}
            className="flex items-center gap-2 text-xs"
            title={s.name}
          >
            <span
              className="inline-block h-2.5 w-2.5 flex-shrink-0 rounded-sm"
              style={{ background: s.color }}
              aria-hidden="true"
            />
            <span className="truncate text-text-secondary">{s.name}</span>
            <span className="ml-auto flex-shrink-0 font-semibold tabular-nums text-text-primary">
              {s.percentage ?? 0}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PieTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const slice = payload[0]?.payload;
  if (!slice) return null;
  return (
    <div className="rounded-xl border border-surface-200 bg-white px-3 py-2 shadow-lg">
      <div className="flex items-center gap-2">
        <span
          className="inline-block h-2.5 w-2.5 rounded-sm"
          style={{ background: slice.color }}
          aria-hidden="true"
        />
        <p className="text-[11px] font-medium uppercase tracking-wider text-text-secondary">
          {slice.name}
        </p>
      </div>
      <p className="mt-1 font-heading text-sm font-semibold text-text-primary">
        {formatPrice(slice.revenue)}
      </p>
      <p className="text-[11px] text-text-secondary">
        {slice.units} unit{slice.units === 1 ? '' : 's'} ·{' '}
        {slice.percentage ?? 0}% of total
      </p>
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
              {row.primary_image ? (
                <img
                  src={row.primary_image}
                  alt=""
                  className="h-11 w-11 flex-shrink-0 rounded-lg object-cover ring-1 ring-surface-200"
                />
              ) : (
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-surface-100 text-text-secondary ring-1 ring-surface-200">
                  <ImageIcon className="h-4 w-4" />
                </div>
              )}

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
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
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
                  chip: 'bg-warning/10 text-warning ring-warning/30',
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

// ─── Empty chart placeholder ──────────────────────────────────────────
function EmptyChart() {
  return (
    <div className="flex h-full flex-col items-center justify-center text-sm text-text-secondary">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <Banknote className="h-5 w-5" />
      </div>
      <p className="font-medium text-text-primary">No revenue recorded</p>
      <p className="mt-1 text-xs">
        In this window yet. Once orders roll in, you'll see the trend here.
      </p>
    </div>
  );
}

// ─── Chart skeleton ───────────────────────────────────────────────────
function ChartSkeleton() {
  return (
    <div className="flex h-full w-full flex-col gap-3 px-4">
      <div className="flex-1 animate-pccraft-shimmer rounded-xl bg-surface-100" />
      <div className="flex justify-between">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-2 w-10 animate-pccraft-shimmer rounded bg-surface-200"
          />
        ))}
      </div>
    </div>
  );
}
