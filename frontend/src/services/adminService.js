import api from '@services/axiosInstance';
const unwrap = (r) => r.data?.data ?? r.data;

// Map the spec's `range` shorthand (7d / 30d / 90d) to the integer
// `?days=N` query the dashboard views expect. Anything not in the table
// falls back to 30.
const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 };
const rangeToDays = (range) => RANGE_DAYS[range] || 30;

export const adminService = {
  // ----- Dashboard (spec mounts these under /admin/analytics/...) -----
  // Backend view takes ?days=N (integer); spec range shorthand mapped client-side.
  dashboard: () => api.get('/admin/analytics/overview/').then(unwrap),
  ordersOverTime: ({ range = '30d' } = {}) =>
    api.get('/admin/analytics/orders-over-time/', { params: { days: rangeToDays(range) } }).then(unwrap),
  revenueOverTime: ({ range = '30d' } = {}) =>
    api.get('/admin/analytics/revenue-over-time/', { params: { days: rangeToDays(range) } }).then(unwrap),
  topProducts: ({ limit = 10 } = {}) =>
    api.get('/admin/analytics/top-products/', { params: { limit } }).then(unwrap),
  topVendors: ({ limit = 10 } = {}) =>
    api.get('/admin/analytics/top-vendors/', { params: { limit } }).then(unwrap),
  categoryDistribution: () =>
    api.get('/admin/analytics/category-distribution/').then(unwrap),
  userGrowth: ({ range = '30d' } = {}) =>
    api.get('/admin/analytics/user-growth/', { params: { days: rangeToDays(range) } }).then(unwrap),

  // ----- Vendors -----
  listVendors: (params) => api.get('/admin/vendors/', { params }).then(unwrap),
  pendingVendors: () => api.get('/admin/vendors/pending/').then(unwrap),
  getVendor: (id) => api.get(`/admin/vendors/${id}/`).then(unwrap),
  approveVendor: (id) => api.patch(`/admin/vendors/${id}/approve/`).then(unwrap),
  rejectVendor: (id, reason) =>
    api.patch(`/admin/vendors/${id}/reject/`, { reason }).then(unwrap),
  requestInfoVendor: (id, message) =>
    api.patch(`/admin/vendors/${id}/request-info/`, { message }).then(unwrap),

  // ----- Users -----
  // AdminUserListView accepts: search, role, status (active|inactive|locked),
  // page, page_size.
  listUsers: (params) => api.get('/admin/users/', { params }).then(unwrap),
  suspendUser: (id, payload) => api.patch(`/admin/users/${id}/suspend/`, payload).then(unwrap),
  activateUser: (id) => api.patch(`/admin/users/${id}/activate/`).then(unwrap),
  changeUserRole: (id, role) => api.patch(`/admin/users/${id}/change-role/`, { role }).then(unwrap),
  unlockUser: (id) => api.patch(`/admin/users/${id}/unlock/`).then(unwrap),
  deleteUser: (id) => api.delete(`/admin/users/${id}/`).then(unwrap),
  hardDeleteUser: (id, payload) => api.delete(`/admin/users/${id}/hard-delete/`, { data: payload }).then(unwrap),

  // ----- Orders -----
  listOrders: (params) => api.get('/admin/orders/', { params }).then(unwrap),
  getOrder: (orderNumber) =>
    api.get(`/admin/orders/${encodeURIComponent(orderNumber)}/`).then(unwrap),

  // ----- Returns -----
  listReturns: (params) => api.get('/admin/returns/', { params }).then(unwrap),

  // ----- Reviews -----
  listReviews: (params) => api.get('/admin/reviews/', { params }).then(unwrap),
  reviewDetail: (id) => api.get(`/admin/reviews/${id}/`).then(unwrap),
  moderateReview: (id, payload) =>
    api.patch(`/admin/reviews/${id}/moderate/`, payload).then(unwrap),
  hideReview: (id) => api.patch(`/admin/reviews/${id}/hide/`).then(unwrap),
  restoreReview: (id) => api.patch(`/admin/reviews/${id}/restore/`).then(unwrap),
  removeVendorReply: (id) => api.delete(`/admin/reviews/${id}/reply/`).then(unwrap),

  // ----- Brands -----
  // Backend ``AdminBrandCollectionView`` reads ``search``, ``is_active``
  // (tri-state ``true|false``), and ``ordering`` from the query string.
  // Front-end params MUST match those names — sending ``q`` (used by
  // the categories list) silently no-ops on the brand endpoint and
  // returns every brand regardless of the search box.
  listBrands: (params) =>
    api.get('/admin/brands/', {
      params: {
        search: params?.q || undefined,
        is_active: params?.is_active,
        ordering: params?.ordering,
        page: params?.page,
        page_size: params?.page_size,
      },
    }).then(unwrap),
  // Paged variant: returns the full APIResponse envelope so the grid
  // page can read ``meta.pagination`` (page / total_pages / has_next /
  // has_previous / total_items). The plain ``listBrands`` above strips
  // meta via ``unwrap`` and is only useful when the caller doesn't
  // need pagination — kept for backwards compatibility with existing
  // call sites.
  listBrandsPage: (params) =>
    api.get('/admin/brands/', {
      params: {
        search: params?.q || undefined,
        is_active: params?.is_active,
        ordering: params?.ordering,
        page: params?.page,
        page_size: params?.page_size,
      },
    }).then((r) => r.data),
  getBrand: (slug) => api.get(`/admin/brands/${slug}/`).then(unwrap),
  createBrand: (data) => api.post('/admin/brands/', data).then(unwrap),
  updateBrand: (slug, data) => api.patch(`/admin/brands/${slug}/`, data).then(unwrap),
  deleteBrand: (slug) => api.delete(`/admin/brands/${slug}/`).then(unwrap),
  restoreBrand: (slug) => api.patch(`/admin/brands/${slug}/restore/`).then(unwrap),
  hardDeleteBrand: (slug) =>
    api.delete(`/admin/brands/${slug}/hard/`).then(unwrap),

  // ----- Categories -----
  listCategories: (params) => api.get('/admin/categories/', { params }).then(unwrap),
  categoryTree: (params) => api.get('/admin/categories/tree/', { params }).then(unwrap),
  getCategory: (slug) => api.get(`/admin/categories/${slug}/`).then(unwrap),
  createCategory: (data) => api.post('/admin/categories/', data).then(unwrap),
  updateCategory: (slug, data) =>
    api.patch(`/admin/categories/${slug}/`, data).then(unwrap),
  deleteCategory: (slug) => api.delete(`/admin/categories/${slug}/`).then(unwrap),
  restoreCategory: (slug) => api.patch(`/admin/categories/${slug}/restore/`).then(unwrap),
  hardDeleteCategory: (slug) =>
    api.delete(`/admin/categories/${slug}/hard/`).then(unwrap),

  // ----- Products (moderation) -----
  // Spec §3163-3175: id-based detail / soft-delete + slug-based
  // hide / restore / hard-delete. Both surfaces coexist so existing
  // vendor console calls (id-keyed) and the admin console
  // (slug-keyed) keep working without breaking each other.
  listProducts: (params) => api.get('/admin/products/', { params }).then(unwrap),
  getProduct: (productId) => api.get(`/admin/products/${productId}/`).then(unwrap),
  deleteProduct: (productId) => api.delete(`/admin/products/${productId}/`).then(unwrap),
  moderateProduct: (productId, payload) =>
    api.patch(`/admin/products/${productId}/moderate/`, payload).then(unwrap),
  hideProduct: (slug, payload) =>
    api.patch(`/admin/products/${encodeURIComponent(slug)}/hide/`, payload).then(unwrap),
  restoreProduct: (slug, payload) =>
    api.patch(`/admin/products/${encodeURIComponent(slug)}/restore/`, payload).then(unwrap),
  hardDeleteProduct: (slug, payload) =>
    api.delete(`/admin/products/${encodeURIComponent(slug)}/`, { data: payload }).then(unwrap),
};

export default adminService;
