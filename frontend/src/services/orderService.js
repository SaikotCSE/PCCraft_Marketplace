// orderService — REST client for Module 4 (Order System).
//
// Endpoints covered (all return the APIResponse envelope → unwrapped):
//
//   Customer — addresses
//     GET    /api/v1/addresses/                   listAddresses(params)
//     POST   /api/v1/addresses/                   createAddress(payload)
//     GET    /api/v1/addresses/<id>/              getAddress(id)
//     PATCH  /api/v1/addresses/<id>/              updateAddress(id, payload)
//     DELETE /api/v1/addresses/<id>/              deleteAddress(id)
//     POST   /api/v1/addresses/<id>/set-default/  setDefaultAddress(id)
//
//   Customer — orders
//     GET  /api/v1/orders/                        listOrders(params)
//     POST /api/v1/orders/                        placeOrder(payload)
//     GET  /api/v1/orders/<order_number>/         getOrder(orderNumber)
//     POST /api/v1/orders/<order_number>/cancel/  cancelOrder(orderNumber)
//
//   Vendor — orders
//     GET   /api/v1/vendor/orders/                       listVendorOrders(params)
//     GET   /api/v1/vendor/orders/<order_number>/        getVendorOrder(orderNumber)
//     PATCH /api/v1/vendor/orders/items/<item_id>/status/ updateVendorItemStatus(itemId, payload)
//
// Field names match the backend serializers verbatim — DO NOT rename.
//   - Order:    order_number, status, payment_status, payment_method,
//               subtotal, shipping_fee, tax, discount, total,
//               items[], shipping_address{}, can_cancel, ...
//   - Item:     id, product_id, product_slug, product_name_snapshot,
//               vendor_id, vendor_name, unit_price, quantity, line_total,
//               item_status, tracking_number (order-level), ...
//   - Address:  id, label, full_name, phone, street_address, address_line2,
//               city, district, postal_code, country, is_default
import api from '@services/axiosInstance';
import { unwrap, unwrapPage } from '@services/envelope';


export const orderService = {
  // ─────────────────────── addresses ───────────────────────
  listAddresses: (params = {}) =>
    api.get('/addresses/', { params }).then(unwrap),

  getAddress: (id) =>
    api.get(`/addresses/${id}/`).then(unwrap),

  createAddress: (payload) =>
    api.post('/addresses/', payload).then(unwrap),

  updateAddress: (id, payload) =>
    api.patch(`/addresses/${id}/`, payload).then(unwrap),

  deleteAddress: (id) =>
    api.delete(`/addresses/${id}/`).then(unwrap),

  setDefaultAddress: (id) =>
    api.post(`/addresses/${id}/set-default/`).then(unwrap),

  // ─────────────────── customer orders ──────────────────────
  /**
   * @param {{status?: string, search?: string, date_from?: string, date_to?: string,
   *          ordering?: 'created_at', page?: number, page_size?: number}} params
   */
  listOrders: (params = {}) =>
    api.get('/orders/', { params }).then(unwrapPage),

  /** @param {{address_id: string, payment_method: string, notes?: string}} payload */
  placeOrder: (payload, config) => api.post('/orders/', payload, config).then(unwrap),

  getOrder: (orderNumber) =>
    api.get(`/orders/${orderNumber}/`).then(unwrap),

  cancelOrder: (orderNumber) =>
    api.post(`/orders/${orderNumber}/cancel/`).then(unwrap),

  /**
   * Customer-side online-gateway payment (bKash / Nagad / Card).
   *
   * Drives payment_status -> PAID and stamps paid_at along with the
   * customer-provided transaction id. Not for cash on delivery: the
   * vendor records that with collectCod().
   *
   * @param {string} orderNumber
   * @param {{trx_id: string, gateway_ref?: string}} payload
   */
  payOnline: (orderNumber, payload, config) =>
    api.post(`/orders/${orderNumber}/pay/`, payload, config).then(unwrap),

  // ──────────────────── vendor orders ───────────────────────
  /** One row per order item; takes the same filters as listOrders. */
  listVendorOrders: (params = {}) =>
    api.get('/vendor/orders/', { params }).then(unwrapPage),

  getVendorOrder: (orderNumber) =>
    api.get(`/vendor/orders/${orderNumber}/`).then(unwrap),

  /**
   * @param {string} itemId
   * @param {{status: string, tracking_number?: string}} payload
   *        CONFIRMED → PROCESSING → SHIPPED → DELIVERED, one step at a time;
   *        CANCELLED only while CONFIRMED.
   */
  updateVendorItemStatus: (itemId, payload) =>
    api.patch(`/vendor/orders/items/${itemId}/status/`, payload).then(unwrap),

  /**
   * Vendor-side acknowledgement that a COD order has been collected
   * from the buyer.
   *
   * @param {string} itemId OrderItem id (not order_number).
   */
  collectCod: (itemId) =>
    api.post(`/vendor/orders/items/${itemId}/cod-collect/`).then(unwrap),
};

export default orderService;
