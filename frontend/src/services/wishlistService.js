import api from '@services/axiosInstance';
import { unwrap } from '@services/envelope';

export const wishlistService = {
  fetch: () => api.get('/wishlist/').then(unwrap),
  // `opts.suppressToast` is forwarded to axios. Background sync paths
  // (anonymous wishlist → server merge on sign-in) pass `{ suppressToast: true }`
  // so a stale local item that 400s on the server doesn't spam the user.
  add: (productId, opts = {}) =>
    api
      .post('/wishlist/items/', { product_id: productId }, { suppressToast: !!opts.suppressToast })
      .then(unwrap),
  remove: (itemId) => api.delete(`/wishlist/items/${itemId}/`).then(unwrap),
  moveToCart: (itemId, quantity = 1) =>
    api
      .post(`/wishlist/items/${itemId}/move-to-cart/`, { quantity })
      .then(unwrap),
};

export default wishlistService;
