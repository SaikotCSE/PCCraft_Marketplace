import api from '@services/axiosInstance';
import { unwrap, unwrapPage } from '@services/envelope';

export const vendorService = {
  // ---- reads (public) ----
  publicProfile: (storeSlug) => api.get(`/vendors/${storeSlug}/`).then(unwrap),

  // ---- vendor dashboard (read) ----
  // Backend mounts the vendor router at /api/v1/vendor/products/ (apps/products/urls.py).
  myProducts: (params) => api.get('/vendor/products/', { params }).then(unwrapPage),
  /** Every product of the vendor, however many pages that takes. */
  allMyProducts: async () => {
    const products = [];
    for (let page = 1, last = 1; page <= last; page += 1) {
      const { results, pagination } = await vendorService.myProducts({ page, page_size: 100 });
      products.push(...results);
      last = pagination.total_pages;
    }
    return products;
  },
  myProduct: (slug) => api.get(`/vendor/products/${slug}/`).then(unwrap),

  // ---- Module 10 — vendor dashboard analytics ----
  // Backend mounts these at /api/v1/vendor/dashboard/* (apps/dashboard/vendor_analytics_urls.py).
  dashboardOverview: () =>
    api.get('/vendor/dashboard/overview/').then(unwrap),
  dashboardRevenueOverTime: (params = {}) =>
    api.get('/vendor/dashboard/revenue-over-time/', { params }).then(unwrap),
  dashboardTopProducts: (params = {}) =>
    api.get('/vendor/dashboard/top-products/', { params }).then(unwrap),
  dashboardLowStock: () =>
    api.get('/vendor/dashboard/low-stock/').then(unwrap),
  dashboardCategoryBreakdown: (params = {}) =>
    api.get('/vendor/dashboard/category-breakdown/', { params }).then(unwrap),

  // ---- vendor product writes ----
  createProduct: (payload) => api.post('/vendor/products/', payload).then(unwrap),
  updateProduct: (slug, payload) => api.patch(`/vendor/products/${slug}/`, payload).then(unwrap),
  deleteProduct: (slug) => api.delete(`/vendor/products/${slug}/`).then(unwrap),

  // ---- vendor image actions ----
  addImages: (slug, formData) =>
    api
      .post(`/vendor/products/${slug}/images/`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then(unwrap),
  deleteImage: (slug, imageId) =>
    api.delete(`/vendor/products/${slug}/images/${imageId}/`).then(unwrap),
  reorderImages: (slug, orderedIds) =>
    api.post(`/vendor/products/${slug}/images/reorder/`, { ids: orderedIds }).then(unwrap),
  setPrimaryImage: (slug, imageId) =>
    api.patch(`/vendor/products/${slug}/images/${imageId}/set-primary/`).then(unwrap),
};

export default vendorService;
