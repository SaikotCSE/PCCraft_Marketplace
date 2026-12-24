// ShopPage — the whole catalogue, or one category of it.
import { Link } from 'react-router-dom';

import PageMeta from '@components/common/PageMeta';
import ProductBrowser from '@components/products/ProductBrowser';
import RecommendationCarousel from '@components/recommendation/RecommendationCarousel';
import { paths } from '@routes/routePaths';
import { recommendationService } from '@services/recommendationService';
import { breadcrumbs, graph } from '@utils/structuredData';

const ShopPage = () => (
  <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
    <ProductBrowser
      header={({ categoryPath }) => <ShopHeader path={categoryPath} />}
      footer={({ categoryPath }) => <TrendingInCategory category={categoryPath.at(-1)} />}
    />
  </div>
);

const SHOP = { name: 'Shop', path: paths.products() };
const categoryAddress = (category) =>
  category ? `${paths.products()}?category=${category.slug}` : paths.products();
const asStep = (category) => ({ name: category.name, path: categoryAddress(category) });

const ShopHeader = ({ path }) => {
  const category = path.at(-1);
  return (
    <header className="mb-6">
      <PageMeta
        title={category?.name ?? 'Shop'}
        description={
          category &&
          (category.description || `Compare prices of ${category.name} from vendors in Bangladesh.`)
        }
        path={categoryAddress(category)}
        data={category && graph(breadcrumbs([SHOP, ...path.map(asStep)]))}
      />
      {category && (
        <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap gap-x-2 text-sm text-text-secondary">
          <Link to={paths.products()} className="hover:text-accent-600">
            Shop
          </Link>
          {path.map(({ slug, name }) => (
            <span key={slug} className="flex gap-x-2">
              <span aria-hidden="true">/</span>
              {slug === category.slug ? (
                <span aria-current="page" className="text-text-primary">
                  {name}
                </span>
              ) : (
                <Link to={`${paths.products()}?category=${slug}`} className="hover:text-accent-600">
                  {name}
                </Link>
              )}
            </span>
          ))}
        </nav>
      )}
      <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">
        {category?.name ?? 'All products'}
      </h1>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">
        {category?.description || 'Browse, filter and compare across every vendor.'}
      </p>
    </header>
  );
};

const TrendingInCategory = ({ category }) =>
  category ? (
    <RecommendationCarousel
      key={category.slug}
      inset={false}
      title={`Trending in ${category.name}`}
      fetchFn={() => recommendationService.getTrending({ category: category.slug, limit: 10 })}
    />
  ) : null;

export default ShopPage;
