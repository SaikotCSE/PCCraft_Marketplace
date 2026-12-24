import api from '@services/axiosInstance';
import { unwrap, unwrapPage } from '@services/envelope';

export const adminService = {
  // ----- Dashboard -----
  dashboard: () => api.get('/admin/analytics/overview/').then(unwrap),
  revenueOverTime: (days) =>
    api.get('/admin/analytics/revenue-over-time/', { params: { days } }).then(unwrap),
  topProducts: (limit) =>
    api.get('/admin/analytics/top-products/', { params: { limit } }).then(unwrap),
  topVendors: (limit) =>
    api.get('/admin/analytics/top-vendors/', { params: { limit } }).then(unwrap),
  categoryDistribution: () =>
    api.get('/admin/analytics/category-distribution/').then(unwrap),

  // ----- Vendors -----
  listVendors: (params) => api.get('/admin/vendors/', { params }).then(unwrapPage),
  approveVendor: (id) => api.patch(`/admin/vendors/${id}/approve/`).then(unwrap),
  rejectVendor: (id, reason) =>
    api.patch(`/admin/vendors/${id}/reject/`, { reason }).then(unwrap),
  requestInfoVendor: (id, message) =>
    api.patch(`/admin/vendors/${id}/request-info/`, { message }).then(unwrap),

  // ----- Users -----
  // AdminUserListView accepts: search, role, status (active|inactive|locked),
  // page, page_size.
  listUsers: (params) => api.get('/admin/users/', { params }).then(unwrapPage),
  suspendUser: (id, payload) => api.patch(`/admin/users/${id}/suspend/`, payload).then(unwrap),
  activateUser: (id) => api.patch(`/admin/users/${id}/activate/`).then(unwrap),
  changeUserRole: (id, role) => api.patch(`/admin/users/${id}/change-role/`, { role }).then(unwrap),
  unlockUser: (id) => api.patch(`/admin/users/${id}/unlock/`).then(unwrap),
  hardDeleteUser: (id, payload) => api.delete(`/admin/users/${id}/hard-delete/`, { data: payload }).then(unwrap),

  // ----- Orders -----
  listOrders: (params) => api.get('/admin/orders/', { params }).then(unwrapPage),
  getOrder: (orderNumber) =>
    api.get(`/admin/orders/${encodeURIComponent(orderNumber)}/`).then(unwrap),

  // ----- Brands -----
  // Brands and categories both take search, is_active, ordering, page and
  // page_size. "Delete" archives; "hard delete" erases.
  listBrands: (params) => api.get('/admin/brands/', { params }).then(unwrapPage),
  getBrand: (slug) => api.get(`/admin/brands/${slug}/`).then(unwrap),
  createBrand: (data) => api.post('/admin/brands/', data).then(unwrap),
  updateBrand: (slug, data) => api.patch(`/admin/brands/${slug}/`, data).then(unwrap),
  deleteBrand: (slug) => api.delete(`/admin/brands/${slug}/`).then(unwrap),
  restoreBrand: (slug) => api.patch(`/admin/brands/${slug}/restore/`).then(unwrap),
  hardDeleteBrand: (slug) =>
    api.delete(`/admin/brands/${slug}/hard/`).then(unwrap),

  // ----- Categories -----
  listCategories: (params) => api.get('/admin/categories/', { params }).then(unwrapPage),
  categoryTree: () => api.get('/admin/categories/tree/').then(unwrap),
  getCategory: (slug) => api.get(`/admin/categories/${slug}/`).then(unwrap),
  createCategory: (data) => api.post('/admin/categories/', data).then(unwrap),
  updateCategory: (slug, data) =>
    api.patch(`/admin/categories/${slug}/`, data).then(unwrap),
  deleteCategory: (slug) => api.delete(`/admin/categories/${slug}/`).then(unwrap),
  restoreCategory: (slug) => api.patch(`/admin/categories/${slug}/restore/`).then(unwrap),
  hardDeleteCategory: (slug) =>
    api.delete(`/admin/categories/${slug}/hard/`).then(unwrap),

  // ----- Products -----
  // DELETE with an id archives; with a slug it erases.
  listProducts: (params) => api.get('/admin/products/', { params }).then(unwrapPage),
  deleteProduct: (productId, payload) =>
    api.delete(`/admin/products/${productId}/`, { data: payload }).then(unwrap),
  moderateProduct: (productId, payload) =>
    api.patch(`/admin/products/${productId}/moderate/`, payload).then(unwrap),
  restoreProduct: (slug, payload) =>
    api.patch(`/admin/products/${encodeURIComponent(slug)}/restore/`, payload).then(unwrap),
  hardDeleteProduct: (slug, payload) =>
    api.delete(`/admin/products/${encodeURIComponent(slug)}/`, { data: payload }).then(unwrap),
};

export default adminService;
