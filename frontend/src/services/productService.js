import api from '@services/axiosInstance';
const unwrap = (r) => r.data?.data ?? r.data;

export const productService = {
  list: (params) => api.get('/products/', { params }).then(unwrap),
  detail: (slug) => api.get(`/products/${slug}/`).then(unwrap),
  trending: () => api.get('/products/trending/').then(unwrap),
  search: (q) => api.get('/search/products/', { params: { q } }).then(unwrap),
  /**
   * Side-by-side comparison payload for 2-4 products.
   * Returns the unwrapped `data` field: `{ products, common_rows, spec_rows, field_groups }`.
   * Backend: `GET /api/v1/products/compare/?ids=<slug>,<slug>`.
   */
  compare: (slugs) => {
    const ids = Array.isArray(slugs) ? slugs.join(',') : String(slugs || '');
    return api.get('/products/compare/', { params: { ids } }).then(unwrap);
  },
};

export default productService;
