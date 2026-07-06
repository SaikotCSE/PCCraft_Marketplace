import api from '@services/axiosInstance';
const unwrap = (r) => r.data?.data ?? r.data;

export const cartService = {
  fetch: () => api.get('/cart/').then(unwrap),
  // `opts.suppressToast` is forwarded to axios as `config.suppressToast`.
  // Background sync paths (anonymous cart → server merge on sign-in)
  // pass `{ suppressToast: true }` so a stale local item that 400s on
  // the server doesn't spam the user with a toast — the call still
  // rejects so the caller's catch block can decide what to do.
  addItem: (payload, opts = {}) =>
    api
      .post('/cart/items/', payload, { suppressToast: !!opts.suppressToast })
      .then(unwrap),
  updateQty: (itemId, quantity) =>
    api.patch(`/cart/items/${itemId}/`, { quantity }).then(unwrap),
  removeItem: (itemId) => api.delete(`/cart/items/${itemId}/`).then(unwrap),
  clear: () => api.delete('/cart/').then(unwrap),
};

export default cartService;
