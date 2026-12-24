import api from '@services/axiosInstance';
import { unwrap, unwrapPage } from '@services/envelope';

export const productService = {
  list: (params) => api.get('/products/', { params }).then(unwrapPage),
  /**
   * What the filters can offer: `{ categories, brands, price, specs }`, each
   * with the number of products it would leave. Takes the filters of `list`.
   */
  facets: (params) => api.get('/products/facets/', { params }).then(unwrap),
  detail: (slug) => api.get(`/products/${slug}/`).then(unwrap),
  /** Does this customer get an email when the product is back in stock? */
  stockAlert: (slug) =>
    api.get(`/products/${slug}/stock-alert/`).then((res) => unwrap(res).subscribed),
  setStockAlert: (slug, wanted) =>
    (wanted ? api.post : api.delete)(`/products/${slug}/stock-alert/`).then(
      (res) => unwrap(res).subscribed,
    ),
  /**
   * Side-by-side comparison payload for 2-4 products.
   * Returns `{ products, common_rows, spec_rows, field_groups }`.
   * @param {string[]} slugs
   */
  compare: (slugs, config) =>
    api.get('/products/compare/', { params: { ids: slugs.join(',') }, ...config }).then(unwrap),
};

export default productService;
