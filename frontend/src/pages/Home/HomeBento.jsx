// HomeBento — the PC builder next to a tile for each kind of PC part.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Cpu, Wrench } from 'lucide-react';

import Skeleton from '@components/common/Skeleton';
import { paths } from '@routes/routePaths';
import { categoryService } from '@services/categoryService';
import { categoryLook } from '@utils/categoryLooks';
import { cn } from '@utils/cn';

import { PC_PARTS } from './pcParts';

const HomeBento = () => {
  const { data: categories, isPending } = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });
  // Without an answer from the server, show the parts without their counts.
  const tiles = categories
    ? PC_PARTS.flatMap((part) => {
        const category = categories.find(({ slug }) => slug === part.slug);
        return category ? [{ ...part, count: category.product_count }] : [];
      })
    : PC_PARTS;

  return (
    <section
      className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
      aria-labelledby="home-bento-heading"
    >
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h2
            id="home-bento-heading"
            className="font-heading text-2xl font-bold text-text-primary sm:text-3xl"
          >
            Shop by category
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Jump straight into the parts you need for your next build.
          </p>
        </div>
        <Link
          to={paths.categories()}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent-700 hover:text-accent-500"
        >
          All categories
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5 lg:gap-5">
        <Link
          to={paths.pcBuilder()}
          className="group relative col-span-2 flex min-h-[260px] flex-col justify-between overflow-hidden rounded-2xl border border-primary-900/15 bg-gradient-to-br from-primary-900 via-primary-800 to-indigo-900 p-6 text-text-inverse shadow-lg shadow-primary-900/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl lg:col-span-1 lg:row-span-2"
        >
          <span className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-accent-500/30 blur-3xl" />
          <span className="pointer-events-none absolute -bottom-16 -left-16 h-44 w-44 rounded-full bg-accent-400/20 blur-3xl" />
          <div className="relative">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-300">
              <Wrench className="h-3 w-3" aria-hidden="true" /> PC builder
            </span>
            <h3 className="mt-4 font-heading text-2xl font-bold leading-tight">
              Build your dream PC
            </h3>
            <p className="mt-3 max-w-xs text-sm text-text-inverse/80">
              Pick the parts and we check that they fit together: socket, memory, size and power.
            </p>
          </div>
          <div className="relative mt-6 flex items-end justify-between gap-2">
            <Cpu className="h-14 w-14 text-accent-400" strokeWidth={1.1} aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-3 py-2 text-xs font-bold text-white shadow-md shadow-accent-500/30 transition group-hover:bg-accent-600">
              Start
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
        </Link>

        {isPending
          ? PC_PARTS.map(({ slug }) => (
              <Skeleton key={slug} className="h-32 w-full" rounded="rounded-2xl" />
            ))
          : tiles.map(({ slug, name, tagline, count }) => {
              const { icon: Icon, text, tile } = categoryLook(slug);
              return (
                <Link
                  key={slug}
                  to={`${paths.products()}?category=${slug}`}
                  className={cn(
                    'group flex min-h-32 flex-col justify-between gap-4 rounded-2xl border border-surface-300 bg-gradient-to-br p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-accent-400 hover:shadow-md',
                    tile,
                  )}
                >
                  <span className="flex items-start justify-between">
                    <span
                      className={cn(
                        'grid h-11 w-11 place-items-center rounded-xl bg-surface-50 shadow-sm',
                        text,
                      )}
                    >
                      <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <ArrowRight
                      className="h-4 w-4 text-text-secondary transition-transform group-hover:translate-x-0.5 group-hover:text-accent-700"
                      aria-hidden="true"
                    />
                  </span>
                  <span>
                    <span className="block font-heading text-sm font-semibold text-text-primary">
                      {name}
                    </span>
                    <span className="mt-0.5 block text-xs text-text-secondary">
                      {count === undefined
                        ? tagline
                        : `${count} product${count === 1 ? '' : 's'}`}
                    </span>
                  </span>
                </Link>
              );
            })}
      </div>
    </section>
  );
};

export default HomeBento;
