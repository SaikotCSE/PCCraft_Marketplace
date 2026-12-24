// ProductGrid — product cards, two in a row on phones and up to four on wide
// screens; or one under the other with their specs (`layout="list"`).
import EmptyState from '@components/common/EmptyState';
import ProductCard from '@components/products/ProductCard';
import ProductRow from '@components/products/ProductRow';
import { useBuildFit } from '@hooks/useBuildFit';
import { cn } from '@utils/cn';

const LAYOUTS = {
  grid: 'grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4',
  list: 'flex flex-col gap-3',
};

const ProductGrid = ({
  products = [],
  layout = 'grid',
  isLoading = false,
  skeletonCount = 8,
  emptyTitle = 'No products found',
  emptyDescription = 'Try adjusting your filters or check back later.',
}) => {
  const fits = useBuildFit(products);

  if (isLoading) {
    return (
      <div className={LAYOUTS[layout]}>
        {Array.from({ length: skeletonCount }, (_, i) => (
          <div
            key={i}
            className={cn(
              'animate-pulse rounded-xl border border-border bg-bg-muted',
              layout === 'list' ? 'h-44' : 'h-80 sm:h-96',
            )}
          />
        ))}
      </div>
    );
  }

  if (!products.length) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  const Product = layout === 'list' ? ProductRow : ProductCard;
  return (
    <div className={LAYOUTS[layout]}>
      {products.map((product) => (
        <Product key={product.id} product={product} fit={fits[product.id]} />
      ))}
    </div>
  );
};

export default ProductGrid;
