// HomeHero — headline and ways in; on large screens with three rotating banners.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  Zap,
  ShieldCheck,
  Truck,
  Wrench,
  Tag,
  RotateCcw,
  Banknote,
} from 'lucide-react';

import { paths } from '@routes/routePaths';
import { categoryLook } from '@utils/categoryLooks';
import { cn } from '@utils/cn';

// Quick category chips that sit under the hero CTAs.
const quickLinks = [
  { label: 'CPUs', to: paths.products() + '?category=cpu', icon: categoryLook('cpu').icon },
  { label: 'GPUs', to: paths.products() + '?category=gpu', icon: categoryLook('gpu').icon },
  { label: 'RAM', to: paths.products() + '?category=ram', icon: categoryLook('ram').icon },
  { label: 'Storage', to: paths.products() + '?category=ssd,hdd', icon: categoryLook('ssd').icon },
  {
    label: 'PSU',
    to: paths.products() + '?category=power-supply',
    icon: categoryLook('power-supply').icon,
  },
];

const slides = [
  {
    id: 'build',
    eyebrow: 'PC Builder',
    title: 'Build a compatible rig in minutes.',
    description: 'We check socket, memory, power and size as you pick parts.',
    cta: { label: 'Open PC Builder', to: paths.pcBuilder(), icon: Wrench },
    accent: 'from-primary-900 via-primary-800 to-indigo-900',
    chips: [
      { icon: ShieldCheck, label: 'Trade-licensed vendors', tone: 'success' },
      { icon: Zap, label: 'Checked as you build', tone: 'warning' },
    ],
    bigIcon: Cpu,
  },
  {
    id: 'shop',
    eyebrow: 'On sale',
    title: 'Parts at a lower price.',
    description: 'See what our stores have discounted right now.',
    cta: { label: 'Shop all deals', to: paths.products() + '?on_sale=true', icon: Tag },
    accent: 'from-rose-700 via-rose-800 to-primary-900',
    chips: [
      { icon: Banknote, label: 'Cash on delivery', tone: 'danger' },
      { icon: Truck, label: 'Flat delivery fee', tone: 'info' },
    ],
    bigIcon: Tag,
  },
  {
    id: 'save',
    eyebrow: 'Verified Vendors',
    title: 'Buy with confidence.',
    description: 'We check the trade license of every store before it can sell.',
    cta: { label: 'Browse brands', to: paths.brands(), icon: ShieldCheck },
    accent: 'from-emerald-800 via-teal-800 to-primary-900',
    chips: [
      { icon: ShieldCheck, label: 'Approved vendors only', tone: 'success' },
      { icon: RotateCcw, label: '7-day returns', tone: 'warning' },
    ],
    bigIcon: ShieldCheck,
  },
];

const toneMap = {
  success: 'bg-success/15 text-success-700',
  warning: 'bg-warning/15 text-warning-700',
  info: 'bg-info/15 text-info-700',
  danger: 'bg-danger/15 text-danger-700',
};

const HomeHero = () => {
  const [active, setActive] = useState(0);

  // Change banner every 6 seconds, unless the visitor is looking at one or
  // has asked for less movement.
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(() => setActive((i) => (i + 1) % slides.length), 6000);
    return () => clearInterval(timer);
  }, [paused]);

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
            Bangladesh’s PC marketplace
          </span>

          <h1 className="mt-5 font-heading text-4xl font-bold leading-tight text-text-primary sm:text-5xl lg:text-6xl">
            Build it. Buy it.{' '}
            <span className="bg-gradient-to-r from-accent-500 to-primary-900 bg-clip-text text-transparent">
              Get it delivered.
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-base text-text-secondary sm:text-lg">
            Shop PC components from approved vendors, or open the PC builder
            and let it check that socket, memory, power and size all fit.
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
        <div
          className="relative hidden lg:col-span-5 lg:block"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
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
                  inert={i !== active}
                >
                  {/* Radial accent */}
                  <div className="pointer-events-none absolute inset-0 rounded-3xl bg-[radial-gradient(circle_at_top_right,rgba(99,102,241,0.35),transparent_60%)]" />

                  <div className="relative">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur">
                      {slide.eyebrow}
                    </span>
                    <h2 className="mt-4 font-heading text-xl font-bold leading-tight">
                      {slide.title}
                    </h2>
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
                      className="inline-flex w-fit items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-xs font-bold text-white shadow-md shadow-accent-500/30 transition hover:-translate-y-0.5 hover:bg-accent-600"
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
            <div className="absolute bottom-0.5 right-2 z-10 flex">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Show slide ${i + 1}`}
                  aria-current={i === active}
                  onClick={() => setActive(i)}
                  className="group grid h-7 min-w-7 place-items-center rounded-full"
                >
                  <span
                    className={cn(
                      'h-1.5 rounded-full transition-all',
                      i === active ? 'w-5 bg-accent-400' : 'w-1.5 bg-white/40 group-hover:bg-white/60'
                    )}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HomeHero;
