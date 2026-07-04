// HomeBento — Newegg-style category bento grid that replaces the old
// flat HomeCategoryGrid.
//
// Layout (mirrors Newegg's `bento-grid-s bento-hero-menu`):
//   ┌───────────┬──────────┬──────────┬──────────┐
//   │           │   CPU    │   GPU    │   RAM    │
//   │   Build   ├──────────┼──────────┼──────────┤
//   │   Your    │   Mobo   │ Storage  │   PSU    │
//   │    PC     ├──────────┴──────────┴──────────┤
//   │  (tall)   │           Case         │ Cooler │
//   └───────────┴────────────────────────┴────────┘
//
// Data comes from categoryService.tree() with a curated fallback so the
// page looks complete on cold start.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Cpu,
  Monitor,
  MemoryStick,
  HardDrive,
  Zap,
  Box,
  Fan,
  Layers,
  ArrowRight,
  Wrench,
} from 'lucide-react';

import Skeleton from '@components/common/Skeleton';
import { categoryService } from '@services/categoryService';
import { paths } from '@routes/routePaths';
import { cn } from '@utils/cn';

// Curated fallback — covers all spec PC builder slots.
const FALLBACK = [
  { slug: 'cpu', name: 'Processors', icon: Cpu, accent: 'from-accent-500/15 to-accent-300/5', tagline: 'Intel & AMD CPUs' },
  { slug: 'gpu', name: 'Graphics Cards', icon: Monitor, accent: 'from-danger/15 to-danger/5', tagline: 'GeForce · Radeon' },
  { slug: 'ram', name: 'Memory', icon: MemoryStick, accent: 'from-warning/15 to-warning/5', tagline: 'DDR4 · DDR5' },
  { slug: 'motherboard', name: 'Motherboards', icon: Layers, accent: 'from-info/15 to-info/5', tagline: 'AM5 · LGA1851' },
  { slug: 'storage', name: 'Storage', icon: HardDrive, accent: 'from-success/15 to-success/5', tagline: 'NVMe · SATA SSD' },
  { slug: 'psu', name: 'Power Supplies', icon: Zap, accent: 'from-accent-500/15 to-accent-300/5', tagline: '80+ Gold · Platinum' },
  { slug: 'case', name: 'PC Cases', icon: Box, accent: 'from-primary-900/15 to-primary-700/5', tagline: 'ATX · mATX · ITX' },
  { slug: 'cpu-cooler', name: 'CPU Coolers', icon: Fan, accent: 'from-info/15 to-info/5', tagline: 'Air · AIO · 360mm' },
];

const HomeBento = () => {
  const [tree, setTree] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let mounted = true;
    categoryService
      .tree()
      .then((data) => {
        if (!mounted) return;
        setTree(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!mounted) return;
        setError(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Merge the API tree into the curated fallback so order stays curated.
  const tiles = useMemo(() => {
    if (error || !tree || tree.length === 0) return FALLBACK;
    const seen = new Set();
    const out = [];
    tree.forEach((cat) => {
      if (!cat?.slug || seen.has(cat.slug)) return;
      const fallback = FALLBACK.find((f) => f.slug === cat.slug);
      out.push({
        slug: cat.slug,
        name: cat.name,
        icon: fallback?.icon ?? Layers,
        accent: fallback?.accent ?? 'from-surface-200 to-surface-100',
        tagline: fallback?.tagline ?? null,
        productCount: cat.product_count ?? cat.children_count,
      });
      seen.add(cat.slug);
    });
    FALLBACK.forEach((f) => {
      if (!seen.has(f.slug)) out.push(f);
    });
    return out;
  }, [tree, error]);

  const isLoading = !tree && !error;

  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8" aria-labelledby="home-bento-heading">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h2 id="home-bento-heading" className="font-heading text-2xl font-bold text-text-primary sm:text-3xl">
            Shop by category
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Jump straight into the parts you need for your next build.
          </p>
        </div>
        <Link
          to={paths.products()}
          className="hidden items-center gap-1 text-sm font-medium text-accent-700 hover:text-accent-500 sm:inline-flex"
        >
          All categories
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:grid-rows-2 lg:gap-5">
        {isLoading
          ? Array.from({ length: 9 }).map((_, i) => (
              <Skeleton
                key={i}
                className={cn(
                  'h-32 w-full rounded-2xl',
                  i === 0 && 'lg:row-span-2 lg:h-full'
                )}
                rounded="rounded-2xl"
              />
            ))
          : (
            <>
              {/* Tall spotlight tile: PC Builder */}
              <Link
                to={paths.pcBuilder()}
                className="group relative col-span-2 row-span-1 flex h-full min-h-[260px] flex-col justify-between overflow-hidden rounded-2xl border border-primary-900/15 bg-gradient-to-br from-primary-900 via-primary-800 to-indigo-900 p-6 text-text-inverse shadow-lg shadow-primary-900/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl sm:col-span-2 lg:col-span-1 lg:row-span-2 lg:p-7"
              >
                <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-accent-500/30 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-16 -left-16 h-44 w-44 rounded-full bg-accent-400/20 blur-3xl" />

                <div className="relative">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-300">
                    <Wrench className="h-3 w-3" /> Spotlight
                  </span>
                  <h3 className="mt-4 font-heading text-2xl font-bold leading-tight sm:text-3xl">
                    Build your<br />dream PC
                  </h3>
                  <p className="mt-3 max-w-xs text-sm text-text-inverse/80">
                    Our compatibility engine checks socket, wattage, RAM type and
                    form-factor — so nothing in your cart fights with anything
                    else.
                  </p>
                </div>

                <div className="relative flex items-center justify-between">
                  <div className="grid place-items-center">
                    <Cpu className="h-20 w-20 text-accent-400 opacity-95" strokeWidth={1.1} />
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-xs font-bold text-primary-900 shadow-md shadow-accent-500/30 transition group-hover:bg-accent-400">
                    Open Builder
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>

              {/* Category tiles */}
              {tiles.slice(0, 8).map((tile) => {
                const Icon = tile.icon;
                return (
                  <Link
                    key={tile.slug}
                    to={`/products?category=${tile.slug}`}
                    className={cn(
                      'group relative flex h-32 flex-col justify-between overflow-hidden rounded-2xl border border-surface-300 bg-surface-50 p-4 shadow-sm transition-all duration-200',
                      'hover:-translate-y-0.5 hover:border-accent-400 hover:shadow-md'
                    )}
                  >
                    <div
                      className={cn(
                        'pointer-events-none absolute inset-0 bg-gradient-to-br opacity-70 transition-opacity group-hover:opacity-100',
                        tile.accent
                      )}
                    />
                    <div className="relative flex items-start justify-between">
                      <span className="grid h-10 w-10 place-items-center rounded-lg bg-surface-50 text-text-primary shadow-sm">
                        <Icon className="h-5 w-5" />
                      </span>
                      <ArrowRight className="h-4 w-4 text-text-secondary transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent-700" />
                    </div>
                    <div className="relative">
                      <p className="font-heading text-sm font-semibold text-text-primary">
                        {tile.name}
                      </p>
                      {tile.tagline && (
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          {tile.tagline}
                        </p>
                      )}
                      {tile.productCount != null && (
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          {tile.productCount} products
                        </p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </>
          )}
      </div>
    </section>
  );
};

export default HomeBento;
