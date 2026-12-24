// AdminDashboardPage — the marketplace at a glance.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Boxes,
  CircleDollarSign,
  Package,
  Receipt,
  ShoppingBag,
  Store,
  Users,
  UserCheck,
} from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import BarList from '@components/charts/BarList';
import TrendChart from '@components/charts/TrendChart';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import { humanise } from '@components/common/StatusBadge';
import StatsTable from '@components/StatsTable';
import { adminService } from '@services/adminService';
import { paths } from '@/routes/routePaths';
import { cn } from '@/utils/cn';
import { formatPrice, formatDate } from '@/utils/formatters';

// ---------- helpers -----------------------------------------------------

const numberFmt = new Intl.NumberFormat('en-BD', { maximumFractionDigits: 0 });
const fmtInt = (n) => (n == null ? '—' : numberFmt.format(Number(n)));

const RANGES = [7, 30, 90]; // days

// ---------- top-level page --------------------------------------------

const AdminDashboardPage = () => {
  usePageTitle('Admin dashboard · PCCraft');
  const [days, setDays] = useState(30);

  const overviewQ = useQuery({
    queryKey: ['admin', 'analytics', 'overview'],
    queryFn: () => adminService.dashboard(),
    staleTime: 60_000,
  });

  const revenueQ = useQuery({
    queryKey: ['admin', 'analytics', 'revenue', days],
    queryFn: () => adminService.revenueOverTime(days),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const categoryQ = useQuery({
    queryKey: ['admin', 'analytics', 'categories'],
    queryFn: () => adminService.categoryDistribution(),
    staleTime: 60_000,
  });

  const topProductsQ = useQuery({
    queryKey: ['admin', 'analytics', 'top-products', 10],
    queryFn: () => adminService.topProducts(10),
    staleTime: 60_000,
  });

  const topVendorsQ = useQuery({
    queryKey: ['admin', 'analytics', 'top-vendors', 10],
    queryFn: () => adminService.topVendors(10),
    staleTime: 60_000,
  });

  const overview = overviewQ.data || {};
  const revenue = revenueQ.data || {};
  const revenueSeries = revenue.series || [];
  const categories = categoryQ.data?.items || [];
  const topProducts = topProductsQ.data?.items || [];
  const topVendors = topVendorsQ.data?.items || [];

  const statusRows = Object.entries(overview.orders_by_status ?? {}).map(([status, count]) => ({
    key: status,
    label: humanise(status),
    value: count,
  }));

  const loading = overviewQ.isLoading;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary">
            Admin dashboard
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Revenue counts confirmed orders, minus refunds
          </p>
        </div>
        {overview.generated_at && (
          <p className="text-xs text-text-secondary">
            Generated {formatDate(overview.generated_at)}
          </p>
        )}
      </header>

      {overviewQ.isError && (
        <ErrorState title="Could not load the figures" onRetry={overviewQ.refetch} />
      )}

      {/* ----- primary KPI cards ------------------------------------ */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PrimaryKpi
          icon={CircleDollarSign}
          label="Total revenue"
          value={formatPrice(overview.total_revenue)}
          loading={loading}
          accent="from-emerald-500/20 to-emerald-500/0"
        />
        <PrimaryKpi
          icon={Receipt}
          label="Total orders"
          value={fmtInt(overview.total_orders)}
          loading={loading}
          accent="from-blue-500/20 to-blue-500/0"
        />
        <PrimaryKpi
          icon={Users}
          label="Total users"
          value={fmtInt(overview.total_users)}
          loading={loading}
          accent="from-violet-500/20 to-violet-500/0"
        />
        <PrimaryKpi
          icon={UserCheck}
          label="Pending approvals"
          value={fmtInt(overview.pending_vendors)}
          loading={loading}
          accent="from-amber-500/20 to-amber-500/0"
          footer={
            <Link
              to={paths.adminVendors()}
              className="text-xs font-semibold text-accent-500 hover:underline"
            >
              Review →
            </Link>
          }
        />
      </section>

      {/* ----- secondary KPI cards ---------------------------------- */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SecondaryKpi icon={Store} label="Vendors" value={fmtInt(overview.total_vendors)} loading={loading} />
        <SecondaryKpi icon={Package} label="Products" value={fmtInt(overview.total_products)} loading={loading} />
        <SecondaryKpi icon={ShoppingBag} label="Orders today" value={fmtInt(overview.orders_today)} loading={loading} />
        <SecondaryKpi icon={Boxes} label="Low stock" value={fmtInt(overview.low_stock_products)} loading={loading} />
      </section>

      {/* ----- row 1: revenue line --------------------------------- */}
      <section className="rounded-xl border border-surface-200 bg-surface p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-base font-semibold text-text-primary">
              Revenue over time
            </h2>
            <p className="text-xs text-text-secondary">
              Total: {formatPrice(revenue.total)}
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-surface-200 bg-surface-50 p-0.5 text-xs">
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                aria-pressed={days === range}
                onClick={() => setDays(range)}
                className={cn(
                  'rounded-md px-3 py-1 font-semibold transition',
                  days === range
                    ? 'bg-accent-500 text-white shadow-sm'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {range} days
              </button>
            ))}
          </div>
        </div>
        {revenueQ.isLoading ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <div className={cn('transition-opacity', revenueQ.isPlaceholderData && 'opacity-60')}>
            {revenueSeries.length === 0 ? (
              <NoData title="No revenue in these days" />
            ) : (
              <TrendChart
                label="Revenue per day"
                unit="৳"
                format={formatPrice}
                points={revenueSeries.map((day) => ({
                  date: day.date,
                  value: Number(day.revenue),
                }))}
              />
            )}
          </div>
        )}
      </section>

      {/* ----- row 2: orders per status, products per category ------ */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-surface-200 bg-surface p-4 shadow-sm lg:col-span-3">
          <h2 className="mb-3 font-heading text-base font-semibold text-text-primary">
            Orders by status
          </h2>
          {loading ? (
            <Skeleton className="h-56 w-full" />
          ) : statusRows.length === 0 ? (
            <NoData title="No orders yet" />
          ) : (
            <BarList rows={statusRows} />
          )}
        </div>
        <div className="rounded-xl border border-surface-200 bg-surface p-4 shadow-sm lg:col-span-2">
          <h2 className="mb-3 font-heading text-base font-semibold text-text-primary">
            Products per category
          </h2>
          {categoryQ.isLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : categories.length === 0 ? (
            <NoData title="No products yet" />
          ) : (
            <BarList
              share
              limit={8}
              rows={categories.map(({ category_id, name, products }) => ({
                key: category_id,
                label: name,
                value: products,
              }))}
            />
          )}
        </div>
      </section>

      {/* ----- row 3: top-10 toggle ------------------------------- */}
      <section className="rounded-xl border border-surface-200 bg-surface p-4 shadow-sm">
        <TopTabs products={topProducts} vendors={topVendors} loading={topProductsQ.isLoading || topVendorsQ.isLoading} />
      </section>
    </div>
  );
};

// ---------- sub-components --------------------------------------------

const NoData = ({ title }) => (
  <EmptyState title={title} className="border-0 bg-transparent py-12" />
);

const PrimaryKpi = ({ icon: Icon, label, value, loading, accent, footer }) => (
  <div className={cn('relative overflow-hidden rounded-xl border border-surface-200 bg-surface p-4 shadow-sm')}>
    <div className={cn('pointer-events-none absolute inset-0 bg-gradient-to-br opacity-60', accent)} />
    <div className="relative flex items-start justify-between">
      <p className="text-xs font-medium uppercase tracking-wide text-text-secondary">
        {label}
      </p>
      {Icon && <Icon className="h-4 w-4 text-text-secondary" aria-hidden="true" />}
    </div>
    <div className="relative mt-2">
      {loading ? (
        <Skeleton className="h-7 w-32" />
      ) : (
        <p className="font-heading text-2xl font-bold text-text-primary">{value}</p>
      )}
    </div>
    {footer && <div className="relative mt-2">{footer}</div>}
  </div>
);

const SecondaryKpi = ({ icon: Icon, label, value, loading }) => (
  <div className="rounded-lg border border-surface-200 bg-surface-50 p-3">
    <div className="flex items-center justify-between">
      <p className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
        {label}
      </p>
      {Icon && <Icon className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />}
    </div>
    <div className="mt-1.5">
      {loading ? <Skeleton className="h-5 w-16" /> : (
        <p className="font-heading text-lg font-semibold text-text-primary">{value}</p>
      )}
    </div>
  </div>
);

const TopTabs = ({ products, vendors, loading }) => {
  const [tab, setTab] = useState('products');
  const rows = tab === 'products' ? products : vendors;
  const productColumns = [
    { key: 'rank', label: '#', align: 'right',
      render: (_, i) => <span className="tabular-nums text-text-secondary">{i + 1}</span> },
    { key: 'name', label: 'Product',
      render: (row) => row.name },
    { key: 'units', label: 'Units sold', align: 'right',
      render: (row) => <span className="tabular-nums">{fmtInt(row.quantity_sold)}</span> },
    { key: 'orders', label: 'Orders', align: 'right',
      render: (row) => <span className="tabular-nums">{fmtInt(row.orders)}</span> },
    { key: 'revenue', label: 'Revenue', align: 'right',
      render: (row) => (
        <span className="font-medium tabular-nums">{formatPrice(row.revenue)}</span>
      ) },
  ];
  const vendorColumns = [
    { key: 'rank', label: '#', align: 'right',
      render: (_, i) => <span className="tabular-nums text-text-secondary">{i + 1}</span> },
    { key: 'name', label: 'Vendor',
      render: (row) => row.business_name,
      sub: (row) => row.email },
    { key: 'units', label: 'Units sold', align: 'right',
      render: (row) => <span className="tabular-nums">{fmtInt(row.quantity_sold)}</span> },
    { key: 'orders', label: 'Orders', align: 'right',
      render: (row) => <span className="tabular-nums">{fmtInt(row.orders)}</span> },
    { key: 'revenue', label: 'Revenue', align: 'right',
      render: (row) => (
        <span className="font-medium tabular-nums">{formatPrice(row.revenue)}</span>
      ) },
  ];
  const columns = tab === 'products' ? productColumns : vendorColumns;

  return (
    <div>
      <div className="mb-3 inline-flex rounded-lg border border-surface-200 bg-surface-50 p-0.5 text-xs">
        {[
          { value: 'products', label: 'Top 10 products' },
          { value: 'vendors', label: 'Top 10 vendors' },
        ].map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            className={cn(
              'rounded-md px-3 py-1 font-semibold transition',
              tab === t.value
                ? 'bg-accent-500 text-white shadow-sm'
                : 'text-text-secondary hover:text-text-primary',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <StatsTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.product_id || row.vendor_id}
        loading={loading}
        emptyTitle="No data yet"
        emptyDescription="The best sellers appear here after the first sales."
      />
    </div>
  );
};

export default AdminDashboardPage;
