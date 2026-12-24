// NavPromoStrip — the slim "moving news" banner under the navbar.
//
// Three lanes, balanced width on lg+:
//   1. Deals          — products on sale now (auto-rotates every 4.5s)
//   2. Ticker         — what the shop offers
//                       (auto-rotates every 4s, marquee-style fade)
//   3. Trust stats    — verified vendors, payment, returns
//
// Hidden on small screens — the mobile search drawer handles that
// real estate instead.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Tag, Truck, BadgeCheck, Sparkles } from 'lucide-react';

import { productService } from '@services/productService';
import { paths } from '@routes/routePaths';
import { FLAT_SHIPPING_FEE } from '@utils/constants';
import { formatPrice } from '@utils/formatters';

// Only promise what the shop really does: these mirror the shipping fee,
// the return window and the vendor review in the backend.
const TICKER_MESSAGES = [
  { icon: Truck, text: `Flat ৳${FLAT_SHIPPING_FEE} delivery on every order`, tone: 'text-info' },
  {
    icon: Sparkles,
    text: 'Build your PC and check that the parts fit together',
    tone: 'text-warning',
  },
  { icon: Tag, text: 'Pay cash on delivery', tone: 'text-success' },
];

const TRUST_STATS = [
  { icon: BadgeCheck, label: 'Verified vendors', sub: 'Trade-licensed' },
  { icon: Truck, label: 'Cash on delivery', sub: 'On every order' },
  { icon: Tag, label: 'Easy returns', sub: '7-day window' },
];

const NavPromoStrip = () => {
  const { data } = useQuery({
    queryKey: ['products', 'navbar-deals'],
    queryFn: () =>
      productService.list({
        on_sale: true,
        in_stock: true,
        ordering: '-discount_percent',
        page_size: 5,
      }),
    staleTime: 5 * 60_000,
  });
  const deals = data?.results ?? [];
  const [tickerIndex, setTickerIndex] = useState(0);
  const [dealIndex, setDealIndex] = useState(0);

  // Tick the rotating chips.
  useEffect(() => {
    if (!deals.length) return undefined;
    const id = setInterval(() => {
      setDealIndex((i) => (i + 1) % deals.length);
    }, 4500);
    return () => clearInterval(id);
  }, [deals.length]);

  useEffect(() => {
    const id = setInterval(() => {
      setTickerIndex((i) => (i + 1) % TICKER_MESSAGES.length);
    }, 4000);
    return () => clearInterval(id);
  }, []);

  const activeDeal = deals[dealIndex % deals.length];

  return (
    <div className="hidden border-t border-accent-500/10 bg-gradient-to-r from-primary-900/80 via-primary-800/70 to-primary-900/80 md:block">
      <div className="mx-auto flex h-10 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        {/* Lane 1 — deals, while there are any */}
        {activeDeal && (
        <div className="flex flex-shrink-0 items-center gap-2">
          <Link
            to={`${paths.products()}?on_sale=true&in_stock=true`}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent-500 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white shadow-sm shadow-accent-500/30 transition hover:bg-accent-600"
          >
            <Tag className="h-3 w-3" />
            Deals
          </Link>

            <Link
              key={activeDeal.id}
              to={paths.productDetail(activeDeal.slug)}
              className="flex max-w-[260px] items-center gap-1.5 truncate text-xs text-text-inverse/80 transition hover:text-accent-300"
            >
              <span className="truncate font-medium">{activeDeal.name}</span>
              <span className="rounded-full bg-danger-700 px-1.5 py-0.5 text-[10px] font-bold text-text-inverse">
                {activeDeal.discount_percent}% OFF
              </span>
              <span className="hidden text-[11px] text-text-inverse/60 sm:inline">
                {formatPrice(activeDeal.effective_price)}
              </span>
            </Link>
        </div>
        )}

        {/* Lane 2 — Ticker (rotating message) */}
        <div className="relative hidden h-6 flex-1 items-center overflow-hidden text-xs lg:flex">
          {TICKER_MESSAGES.map((m, i) => {
            const Icon = m.icon;
            const isActive = i === tickerIndex;
            return (
              <span
                key={i}
                className={`absolute inset-0 flex items-center gap-2 transition-all duration-500 ease-in-out ${
                  isActive
                    ? 'translate-y-0 opacity-100'
                    : '-translate-y-2 opacity-0'
                } ${m.tone}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">{m.text}</span>
              </span>
            );
          })}
        </div>

        {/* Lane 3 — Trust stats */}
        <div className="ml-auto hidden items-center gap-4 text-[11px] text-text-inverse/70 xl:flex">
          {TRUST_STATS.map((s) => {
            const Icon = s.icon;
            return (
              <span key={s.label} className="flex items-center gap-1.5">
                <Icon className="h-3.5 w-3.5 text-accent-300" />
                <span className="font-medium text-text-inverse/80">
                  {s.label}
                </span>
                <span className="text-text-inverse/65">· {s.sub}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default NavPromoStrip;
