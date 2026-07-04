// HomeComboBuilder — Newegg-style "personalized combo" rail.
//
// Newegg pairs two themed cards (AMD vs Intel) that pre-filter the
// shop to a specific CPU vendor. We do the same, plus a neutral
// "Pick anything" option for users without a brand preference. The
// colour treatment comes from Newegg's `personalized-combo-amd`
// vs `personalized-combo-intel` classNames.
import { Link } from 'react-router-dom';
import { ArrowRight, Cpu, Sparkles } from 'lucide-react';

import { paths } from '@routes/routePaths';

const combos = [
  {
    id: 'amd',
    brand: 'AMD',
    eyebrow: 'Ryzen Power',
    title: 'Build around AMD',
    description:
      'AM5 platform, DDR5, PCIe 5.0. Pair a Ryzen 7 7800X3D with a 7000-series board.',
    cta: { label: 'Shop AMD builds', brand: 'amd' },
    accent: 'from-orange-600 via-red-700 to-rose-800',
    accentText: 'text-orange-300',
    glow: 'bg-orange-400/30',
  },
  {
    id: 'intel',
    brand: 'Intel',
    eyebrow: 'Core Ultra',
    title: 'Build around Intel',
    description:
      'LGA1851 / LGA1700 boards, DDR4/DDR5. Pair a Core Ultra with a Z-series motherboard.',
    cta: { label: 'Shop Intel builds', brand: 'intel' },
    accent: 'from-sky-700 via-blue-800 to-indigo-900',
    accentText: 'text-sky-300',
    glow: 'bg-sky-400/30',
  },
];

const HomeComboBuilder = () => (
  <section
    className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
    aria-labelledby="home-combo-heading"
  >
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-accent-700">
          Combo Builder
        </p>
        <h2
          id="home-combo-heading"
          className="font-heading text-2xl font-bold text-text-primary sm:text-3xl"
        >
          Pick your CPU. We’ll handle the rest.
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-text-secondary">
          Pre-filtered combos that match compatible motherboards, memory and PSUs —
          the way Newegg does it.
        </p>
      </div>
      <Link
        to={paths.pcBuilder()}
        className="hidden items-center gap-1 text-sm font-medium text-accent-700 hover:text-accent-500 sm:inline-flex"
      >
        <Sparkles className="h-4 w-4" />
        Open full Builder
      </Link>
    </div>

    <div className="grid gap-5 md:grid-cols-2">
      {combos.map((c) => (
        <div
          key={c.id}
          className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br ${c.accent} p-6 text-text-inverse shadow-lg shadow-primary-900/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl sm:p-8`}
        >
          {/* Glow accents */}
          <div className={`pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full ${c.glow} blur-3xl`} />
          <div className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-white/5 blur-3xl" />

          <div className="relative flex flex-col gap-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur ${c.accentText}`}
                >
                  <Cpu className="h-3 w-3" /> {c.eyebrow}
                </span>
                <h3 className="mt-3 font-heading text-2xl font-bold leading-tight sm:text-3xl">
                  {c.title}
                </h3>
                <p className="mt-2 max-w-md text-sm text-text-inverse/85">
                  {c.description}
                </p>
              </div>
              <span className="grid h-16 w-16 flex-shrink-0 place-items-center rounded-2xl bg-white/10 text-3xl font-black tracking-tight text-white shadow-inner backdrop-blur">
                {c.brand === 'AMD' ? 'AMD' : 'i'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to={`${paths.products()}?brand=${c.cta.brand}`}
                className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2.5 text-sm font-bold text-primary-900 shadow-md transition hover:-translate-y-0.5"
              >
                {c.cta.label}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                to={paths.pcBuilder()}
                className="inline-flex items-center gap-2 rounded-md border border-white/25 px-4 py-2.5 text-sm font-semibold text-text-inverse/90 transition hover:bg-white/10"
              >
                Start a {c.brand} build
              </Link>
            </div>
          </div>
        </div>
      ))}
    </div>
  </section>
);

export default HomeComboBuilder;