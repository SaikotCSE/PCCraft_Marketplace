// HomeHero — top-of-page hero block on the HomePage.
//
// Per spec §1.2 (single light theme, navy chrome) we render the hero
// on the page's surface-100 background with a deep navy → indigo
// gradient panel inside. Copy + dual CTAs on the left, a 3-slide
// banner carousel on the right — Newegg's "HeroBanner_top / middle
// / bottom" pattern adapted for PCCraft (Build, Shop, Save).
//
// Each slide is purely decorative (SVG + tokens), keeping the page
// useful offline / cold-start while still feeling like a real
// marketplace landing.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  MemoryStick,
  HardDrive,
  Monitor,
  Zap,
  ShieldCheck,
  Truck,
  Wrench,
  Tag,
  Percent,
} from 'lucide-react';

import { paths } from '@routes/routePaths';
import { cn } from '@utils/cn';

// Quick category chips that sit under the hero CTAs.
const quickLinks = [
  { label: 'CPUs', to: paths.products() + '?category=cpu', icon: Cpu },
  { label: 'GPUs', to: paths.products() + '?category=gpu', icon: Monitor },
  { label: 'RAM', to: paths.products() + '?category=ram', icon: MemoryStick },
  { label: 'Storage', to: paths.products() + '?category=storage', icon: HardDrive },
  { label: 'PSU', to: paths.products() + '?category=psu', icon: Zap },
];

// Three slides — each is a self-contained mini "banner".
// Newegg's hero rotates promo banners every few seconds; we match.
const slides = [
  {
    id: 'build',
    eyebrow: 'PC Builder',
    title: 'Build a compatible rig in minutes.',
    description: '10+ automated checks — socket, RAM, wattage, form factor.',
    cta: { label: 'Open PC Builder', to: paths.pcBuilder(), icon: Wrench },
    accent: 'from-primary-900 via-primary-800 to-indigo-900',
    chips: [
      { icon: ShieldCheck, label: 'Trade-licensed vendors', tone: 'success' },
      { icon: Zap, label: 'Real-time compatibility', tone: 'warning' },
    ],
    bigIcon: Cpu,
  },
  {
    id: 'shop',
    eyebrow: 'Today’s Best Deals',
    title: 'Up to 30% off components.',
    description: 'Hand-picked discounts from verified stores across Bangladesh.',
    cta: { label: 'Shop all deals', to: paths.products() + '?on_sale=true', icon: Tag },
    accent: 'from-rose-700 via-rose-800 to-primary-900',
    chips: [
      { icon: Percent, label: 'New deals every Monday', tone: 'danger' },
      { icon: Truck, label: 'Fast Dhaka delivery', tone: 'info' },
    ],
    bigIcon: Tag,
  },
  {
    id: 'save',
    eyebrow: 'Verified Vendors',
    title: 'Buy with confidence.',
    description: 'Every store is trade-licensed and manually approved.',
    cta: { label: 'Browse brands', to: paths.brands(), icon: ShieldCheck },
    accent: 'from-emerald-800 via-teal-800 to-primary-900',
    chips: [
      { icon: ShieldCheck, label: 'Approved vendors only', tone: 'success' },
      { icon: RotateCcwIcon, label: '7-day returns', tone: 'warning' },
    ],
    bigIcon: ShieldCheck,
  },
];

// Tiny inline icon alias so the slide config above stays clean.
import { RotateCcw as RotateCcwIcon } from 'lucide-react';

const toneMap = {
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  info: 'bg-info/15 text-info',
  danger: 'bg-danger/15 text-danger',
};

const HomeHero = () => {
  const [active, setActive] = useState(0);

  // Auto-rotate every 6s — pause on user interaction (handled by re-render).
  useEffect(() => {
    const t = setInterval(() => {
      setActive((i) => (i + 1) % slides.length);
    }, 6000);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="relative overflow-hidden border-b border-surface-300 bg-surface-100">
      {/* Decorative background grid + blobs */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-32 -top-32 h-72 w-72 rounded-full bg-accent-500/20 blur-3xl" />
        <div className="absolute -right-24 top-12 h-80 w-80 rounded-full bg-primary-900/10 blur-3xl" />
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full opacity-[0.06]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="hero-grid"
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
            >
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#0F172A" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#hero-grid)" />
        </svg>
      </div>

      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
        {/* Left — copy + CTAs (static, unchanged) */}
        <div className="lg:col-span-7">
          <span className="inline-flex items-center gap-2 rounded-full border border-accent-300 bg-accent-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-accent-700">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent-500" />
            Bangladesh's PC Marketplace
          </span>

          <h1 className="mt-5 font-heading text-4xl font-bold leading-tight text-text-primary sm:text-5xl lg:text-6xl">
            Build it. Buy it.{' '}
            <span className="bg-gradient-to-r from-accent-500 to-primary-900 bg-clip-text text-transparent">
              Ship it faster.
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-base text-text-secondary sm:text-lg">
            Shop verified PC components from trusted vendors, or open the
            PC Builder for an automated compatibility check across 10+ hardware
            rules — wattage, socket, form factor and more.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to={paths.products()}
              className="group inline-flex items-center gap-2 rounded-md bg-accent-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-accent-500/30 transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent-600"
            >
              Shop all products
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
            <Link
              to={paths.pcBuilder()}
              className="inline-flex items-center gap-2 rounded-md border border-primary-900/15 bg-surface-50 px-5 py-3 text-sm font-semibold text-text-primary shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-900/30 hover:shadow-md"
            >
              <Cpu className="h-4 w-4" />
              Open PC Builder
            </Link>
          </div>

          {/* Quick category chips */}
          <div className="mt-8 flex flex-wrap gap-2">
            {quickLinks.map((q) => {
              const Icon = q.icon;
              return (
                <Link
                  key={q.label}
                  to={q.to}
                  className="group inline-flex items-center gap-2 rounded-full border border-surface-300 bg-surface-50 px-3.5 py-1.5 text-xs font-medium text-text-secondary shadow-sm transition hover:border-accent-400 hover:text-accent-700"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {q.label}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Right — rotating banner carousel */}
        <div className="relative hidden lg:col-span-5 lg:block">
          <div className="relative mx-auto aspect-square w-full max-w-md overflow-hidden rounded-3xl border border-surface-300 shadow-2xl shadow-primary-900/30">
            {slides.map((slide, i) => {
              const BigIcon = slide.bigIcon;
              const CtaIcon = slide.cta.icon;
              return (
                <div
                  key={slide.id}
                  className={cn(
                    'absolute inset-0 flex flex-col justify-between p-7 bg-gradient-to-br text-text-inverse transition-opacity duration-700',
                    slide.accent,
                    i === active ? 'opacity-100' : 'pointer-events-none opacity-0'
                  )}
                  aria-hidden={i !== active}
                >
                  {/* Radial accent */}
                  <div className="pointer-events-none absolute inset-0 rounded-3xl bg-[radial-gradient(circle_at_top_right,rgba(99,102,241,0.35),transparent_60%)]" />

                  <div className="relative">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur">
                      {slide.eyebrow}
                    </span>
                    <h3 className="mt-4 font-heading text-xl font-bold leading-tight">
                      {slide.title}
                    </h3>
                    <p className="mt-2 max-w-xs text-sm text-text-inverse/85">
                      {slide.description}
                    </p>
                  </div>

                  <div className="relative grid place-items-center">
                    <BigIcon className="h-28 w-28 text-accent-400 opacity-90" strokeWidth={1.1} />
                  </div>

                  <div className="relative flex flex-col gap-3">
                    <Link
                      to={slide.cta.to}
                      className="inline-flex w-fit items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-xs font-bold text-primary-900 shadow-md shadow-accent-500/30 transition hover:-translate-y-0.5 hover:bg-accent-400"
                    >
                      <CtaIcon className="h-3.5 w-3.5" />
                      {slide.cta.label}
                    </Link>
                    <div className="flex flex-wrap gap-1.5">
                      {slide.chips.map(({ icon: ChipIcon, label, tone }) => (
                        <span
                          key={label}
                          className="inline-flex items-center gap-1.5 rounded-full bg-surface-50/95 px-2.5 py-1 text-[11px] font-semibold text-text-primary shadow"
                        >
                          <span
                            className={cn(
                              'grid h-4 w-4 place-items-center rounded-full',
                              toneMap[tone] ?? toneMap.success
                            )}
                          >
                            <ChipIcon className="h-3 w-3" />
                          </span>
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Slide indicators */}
            <div className="absolute bottom-3 right-4 z-10 flex gap-1.5">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Show slide ${i + 1}`}
                  onClick={() => setActive(i)}
                  className={cn(
                    'h-1.5 rounded-full transition-all',
                    i === active ? 'w-5 bg-accent-400' : 'w-1.5 bg-white/40 hover:bg-white/60'
                  )}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HomeHero;