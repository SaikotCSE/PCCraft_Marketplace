// structuredData — facts for search engines, in the words of schema.org.
// Google shows them next to a result: price, stock, stars, breadcrumbs.
import { mediaUrl } from '@utils/mediaUrl';

const absolute = (path) => new URL(path, window.location.origin).href;

/** @param {{ name: string, path: string }[]} steps from the shop to the page itself */
export const breadcrumbs = (steps) => ({
  '@type': 'BreadcrumbList',
  itemListElement: steps.map(({ name, path }, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    item: absolute(path),
  })),
});

/** A product as the API describes it on its own page. */
export const productFacts = (product, path) => ({
  '@type': 'Product',
  name: product.name,
  sku: product.sku,
  description: product.short_description || product.description || undefined,
  category: product.category?.name,
  brand: product.brand && { '@type': 'Brand', name: product.brand.name },
  image: (product.images ?? []).map(({ image }) => absolute(mediaUrl(image))),
  aggregateRating:
    product.review_count > 0
      ? {
          '@type': 'AggregateRating',
          ratingValue: Number(product.average_rating),
          reviewCount: product.review_count,
        }
      : undefined,
  offers: {
    '@type': 'Offer',
    url: absolute(path),
    price: product.effective_price,
    priceCurrency: 'BDT',
    itemCondition: 'https://schema.org/NewCondition',
    availability: `https://schema.org/${product.stock_quantity > 0 ? 'InStock' : 'OutOfStock'}`,
    seller: product.vendor && { '@type': 'Organization', name: product.vendor.store_name },
  },
});

export const graph = (...things) => ({ '@context': 'https://schema.org', '@graph': things });
