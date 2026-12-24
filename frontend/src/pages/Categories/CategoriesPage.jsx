// CategoriesPage — every category, with its subcategories.
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import PageMeta from '@components/common/PageMeta';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import { paths } from '@routes/routePaths';
import { categoryService } from '@services/categoryService';
import { categoryLook } from '@utils/categoryLooks';
import { cn } from '@utils/cn';

const GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';
const linkTo = (category) => `${paths.products()}?category=${category.slug}`;

const CategoryCard = ({ category }) => (
  <li className="flex flex-col rounded-xl border border-border bg-surface p-4 transition hover:border-accent-300 hover:shadow-md sm:p-5">
    <Link to={linkTo(category)} className="group flex flex-1 items-center gap-4">
      <CategoryIcon slug={category.slug} />
      <span className="min-w-0 flex-1">
        <span className="block font-heading text-lg font-semibold text-text-primary group-hover:text-accent-600">
          {category.name}
        </span>
        <span className="line-clamp-2 block text-sm text-text-secondary">
          {category.description}
        </span>
        <span className="mt-1 block text-xs font-medium text-text-secondary">
          {category.product_count} product{category.product_count === 1 ? '' : 's'}
        </span>
      </span>
      <ArrowRight
        className="h-5 w-5 shrink-0 text-text-secondary transition-transform group-hover:translate-x-0.5 group-hover:text-accent-600"
        aria-hidden="true"
      />
    </Link>
    {category.children?.length > 0 && (
      <ul className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
        {category.children.map((child) => (
          <li key={child.slug}>
            <Link
              to={linkTo(child)}
              className="inline-flex rounded-full border border-border px-3 py-1 text-xs font-medium text-text-secondary hover:border-accent-400 hover:text-accent-600"
            >
              {child.name}
            </Link>
          </li>
        ))}
      </ul>
    )}
  </li>
);

const CategoryIcon = ({ slug }) => {
  const { icon: Icon, text, tile } = categoryLook(slug);
  return (
    <span
      className={cn(
        'grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-gradient-to-br',
        tile,
        text,
      )}
    >
      <Icon className="h-8 w-8" strokeWidth={1.5} aria-hidden="true" />
    </span>
  );
};

const CategoriesPage = () => {
  const { data: categories, isPending, isError, refetch } = useQuery({
    queryKey: ['categories-tree'],
    queryFn: () => categoryService.tree(),
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <PageMeta
        title="All categories"
        description="Processors, motherboards, graphics cards, laptops, monitors and more: every category of PCCraft Marketplace."
        path={paths.categories()}
      />
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">Categories</h1>
        <p className="mt-1 text-sm text-text-secondary">
          From processors to headsets: pick a category to see its products.
        </p>
      </header>

      {isPending ? (
        <div className={GRID}>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full" rounded="rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState title="Could not load the categories" onRetry={refetch} />
      ) : categories.length === 0 ? (
        <EmptyState title="No categories yet" />
      ) : (
        <ul className={GRID}>
          {categories.map((category) => (
            <CategoryCard key={category.slug} category={category} />
          ))}
        </ul>
      )}
    </div>
  );
};

export default CategoriesPage;
