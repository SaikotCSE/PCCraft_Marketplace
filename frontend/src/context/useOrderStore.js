// useOrderStore — Zustand store for Module 4 (Order System).
//
// Three slices:
//   1. addresses — the customer's address book (incl. `defaultAddressId`).
//   2. orders    — customer's order history + `lastPlacedOrder` so the
//                  CheckoutPage can redirect to its detail page.
//   3. vendorOrders — vendor's incoming orders + per-item status updates.
//
// Mirrors the useCartStore conventions:
//   - action methods `throw` on failure so React Query / call-sites can
//     display errors via toast.
//   - snapshot-and-rollback pattern on mutating actions so the UI
//     reverts on server rejection.
//   - one `isLoading` flag per slice, plus a single `error` string.
import { create } from 'zustand';

import { orderService } from '@services/orderService';

/**
 * Convert a DRF error payload (`{field: ["msg"]}` or `{detail: "msg"}` or
 * a plain string) into a one-line, human-readable message. Returns an
 * empty string when the payload doesn't look like an error body so the
 * caller can fall back to err.message.
 */
function formatApiError(body) {
  if (!body) return '';
  if (typeof body === 'string') return body;
  if (Array.isArray(body)) return body.filter(Boolean).join('; ');
  if (typeof body === 'object') {
    if (typeof body.detail === 'string') return body.detail;
    const parts = [];
    for (const [field, msgs] of Object.entries(body)) {
      if (msgs == null) continue;
      const list = Array.isArray(msgs) ? msgs : [msgs];
      for (const m of list) {
        if (!m) continue;
        parts.push(field === 'non_field_errors' || field === '__all__' ? String(m) : `${field}: ${m}`);
      }
    }
    return parts.join('; ');
  }
  return '';
}

const initial = {
  addresses: [],
  defaultAddressId: null,
  addressesLoading: false,
  addressError: null,

  orders: [],
  ordersMeta: { count: 0, page: 1, pageSize: 20, hasNext: false },
  currentOrder: null,
  lastPlacedOrder: null,
  ordersLoading: false,
  ordersError: null,

  vendorOrders: [],
  vendorOrdersMeta: { count: 0, page: 1, pageSize: 20, hasNext: false },
  // Last params handed to fetchVendorOrders — reused by updateItemStatus
  // and collectCod so the list refresh respects the active tab/date
  // filters instead of falling back to "all orders ever".
  vendorOrdersParams: {},
  vendorCurrentOrder: null,
  vendorLoading: false,
  vendorError: null,
};

export const useOrderStore = create((set, get) => ({
  ...initial,

  // ─────────────────────── reset ───────────────────────
  reset: () => set({ ...initial }),
  resetOrders: () =>
    set({
      orders: [],
      ordersMeta: initial.ordersMeta,
      currentOrder: null,
      lastPlacedOrder: null,
      ordersLoading: false,
      ordersError: null,
    }),
  resetVendor: () =>
    set({
      vendorOrders: [],
      vendorOrdersMeta: initial.vendorOrdersMeta,
      vendorOrdersParams: initial.vendorOrdersParams,
      vendorCurrentOrder: null,
      vendorLoading: false,
      vendorError: null,
    }),

  // ─────────────────────── addresses ───────────────────
  fetchAddresses: async () => {
    set({ addressesLoading: true, addressError: null });
    try {
      const data = await orderService.listAddresses();
      const list = data?.results || data?.data || data || [];
      const defaultAddr = list.find((a) => a.is_default);
      set({
        addresses: list,
        defaultAddressId: defaultAddr ? defaultAddr.id : null,
      });
      return list;
    } catch (err) {
      set({ addressError: err.message || 'Failed to load addresses' });
      throw err;
    } finally {
      set({ addressesLoading: false });
    }
  },

  createAddress: async (payload) => {
    try {
      const created = await orderService.createAddress(payload);
      const list = [...get().addresses, created];
      const defaultId = created.is_default ? created.id : get().defaultAddressId;
      // If this is the first address the backend auto-defaults it; reflect that.
      const normalized = list.map((a) =>
        a.id === created.id
          ? a
          : created.is_default
          ? { ...a, is_default: false }
          : a
      );
      set({
        addresses: normalized,
        defaultAddressId:
          defaultId || (normalized.length === 1 ? normalized[0].id : defaultId),
      });
      return created;
    } catch (err) {
      set({ addressError: err.message || 'Failed to create address' });
      throw err;
    }
  },

  updateAddress: async (id, payload) => {
    const snapshot = get().addresses;
    const optimistic = snapshot.map((a) =>
      a.id === id ? { ...a, ...payload } : a
    );
    set({ addresses: optimistic });
    try {
      const updated = await orderService.updateAddress(id, payload);
      const list = get().addresses.map((a) => (a.id === id ? updated : a));
      set({ addresses: list });
      return updated;
    } catch (err) {
      set({ addresses: snapshot, addressError: err.message });
      throw err;
    }
  },

  deleteAddress: async (id) => {
    const snapshot = get().addresses;
    const filtered = snapshot.filter((a) => a.id !== id);
    set({
      addresses: filtered,
      defaultAddressId:
        get().defaultAddressId === id
          ? filtered.find((a) => a.is_default)?.id || null
          : get().defaultAddressId,
    });
    try {
      await orderService.deleteAddress(id);
    } catch (err) {
      set({ addresses: snapshot, addressError: err.message });
      throw err;
    }
  },

  setDefaultAddress: async (id) => {
    const snapshot = get().addresses;
    // Optimistic — flip is_default on all addresses locally.
    const optimistic = snapshot.map((a) => ({ ...a, is_default: a.id === id }));
    set({ addresses: optimistic, defaultAddressId: id });
    try {
      await orderService.setDefaultAddress(id);
    } catch (err) {
      set({ addresses: snapshot, addressError: err.message });
      throw err;
    }
  },

  // ─────────────────────── customer orders ─────────────
  fetchOrders: async (params = {}) => {
    set({ ordersLoading: true, ordersError: null });
    try {
      const data = await orderService.listOrders(params);
      const list = data?.results || data?.data || data || [];
      const meta = {
        count: data?.count ?? list.length,
        page: data?.page ?? params.page ?? 1,
        pageSize: data?.page_size ?? params.page_size ?? 20,
        hasNext: !!data?.next,
      };
      set({ orders: list, ordersMeta: meta });
      return list;
    } catch (err) {
      set({ ordersError: err.message || 'Failed to load orders' });
      throw err;
    } finally {
      set({ ordersLoading: false });
    }
  },

  fetchOrder: async (orderNumber) => {
    set({ ordersError: null });
    try {
      const data = await orderService.getOrder(orderNumber);
      set({ currentOrder: data });
      return data;
    } catch (err) {
      set({ ordersError: err.message || 'Failed to load order' });
      throw err;
    }
  },

  placeOrder: async ({ address_id, notes = '', payment_method = 'COD' } = {}) => {
    set({ ordersError: null });
    try {
      // COD-only platform: forward the chosen method (currently always
      // "COD") so the backend can stamp it on the Order row. The store
      // doesn't care about the value -- validation lives in the API.
      const data = await orderService.placeOrder({
        address_id,
        notes,
        payment_method,
      });
      const created = data?.order || data; // envelope may wrap under "order"
      const orderNumber = created?.order_number;
      set({
        lastPlacedOrder: created,
        currentOrder: created,
      });
      return created;
    } catch (err) {
      // Axios places the JSON body DRF sent on err.response.data; for
      // validation errors that's a {field: [msgs]} object which is far
      // more helpful than err.message ("Request failed with status 400").
      const detail = err?.response?.data;
      const friendly = formatApiError(detail) || err.message || 'Failed to place order';
      set({ ordersError: friendly });
      throw err;
    }
  },

  cancelOrder: async (orderNumber) => {
    try {
      const data = await orderService.cancelOrder(orderNumber);
      // Update both `orders` list and `currentOrder` if it's the same one.
      const updated = data?.order || data;
      set({
        orders: get().orders.map((o) =>
          o.order_number === orderNumber ? { ...o, ...updated, status: 'CANCELLED' } : o
        ),
        currentOrder:
          get().currentOrder?.order_number === orderNumber
            ? { ...get().currentOrder, ...updated, status: 'CANCELLED' }
            : get().currentOrder,
      });
      return updated;
    } catch (err) {
      set({ ordersError: err.message || 'Failed to cancel order' });
      throw err;
    }
  },

  // COD orders don't have a gateway webhook, so the customer (or staff
  // on their behalf) flips the flag manually from the order detail page
  // once the courier hands over the cash. Server-side the action is
  // restricted to COD orders whose parent is DELIVERED. Backend stamps
  // paid_at and we mirror it into the in-memory currentOrder / list
  // rows so the timeline reflects the change without a refetch.
  markPaid: async (orderNumber) => {
    try {
      const data = await orderService.markPaid(orderNumber);
      const updated = data?.order || data;
      const paid = {
        ...updated,
        payment_status: 'PAID',
        paid_at: updated?.paid_at || new Date().toISOString(),
      };
      set({
        orders: get().orders.map((o) =>
          o.order_number === orderNumber ? { ...o, ...paid } : o
        ),
        currentOrder:
          get().currentOrder?.order_number === orderNumber
            ? { ...get().currentOrder, ...paid }
            : get().currentOrder,
      });
      return paid;
    } catch (err) {
      set({ ordersError: err.message || 'Failed to mark order as paid' });
      throw err;
    }
  },

  // Customer-side online-gateway payment (bKash / Nagad / Card). Drives
  // payment_status -> PAID, stamps paid_at and persists the supplied
  // trx_id. Mirrors into currentOrder + orders[].
  payOnline: async (orderNumber, payload) => {
    try {
      const data = await orderService.payOnline(orderNumber, payload);
      const updated = data?.order || data;
      const paid = {
        ...updated,
        payment_status: 'PAID',
        paid_at: updated?.paid_at || new Date().toISOString(),
        payment_trx_id:
          updated?.payment_trx_id || payload?.trx_id || '',
      };
      set({
        orders: get().orders.map((o) =>
          o.order_number === orderNumber ? { ...o, ...paid } : o
        ),
        currentOrder:
          get().currentOrder?.order_number === orderNumber
            ? { ...get().currentOrder, ...paid }
            : get().currentOrder,
      });
      return paid;
    } catch (err) {
      const detail = err?.response?.data;
      const friendly = formatApiError(detail) || err.message || 'Failed to record payment';
      set({ ordersError: friendly });
      throw err;
    }
  },

  // Vendor-side COD collection. The vendor (or their courier operator)
  // hits this when the buyer hands over the cash. Server-side flips
  // the *parent* order's payment_status to PAID; we mirror that into
  // vendorCurrentOrder and any matching vendorOrders row.
  collectCod: async (itemId) => {
    try {
      const data = await orderService.collectCod(itemId);
      const updated = data?.order || data;
      const paid = {
        ...updated,
        payment_status: 'PAID',
        paid_at: updated?.paid_at || new Date().toISOString(),
      };
      set({
        vendorCurrentOrder:
          get().vendorCurrentOrder?.order_number === paid?.order_number
            ? { ...get().vendorCurrentOrder, ...paid }
            : get().vendorCurrentOrder,
      });
      // Re-pull the list view so the COD row flips to PAID and any
      // sibling items on the same order inherit the new payment status.
      await get().fetchVendorOrders(get().vendorOrdersParams || {});
      return paid;
    } catch (err) {
      set({ vendorError: err.message || 'Failed to collect COD' });
      throw err;
    }
  },

  // ─────────────────────── vendor orders ───────────────
  fetchVendorOrders: async (params = {}) => {
    set({ vendorLoading: true, vendorError: null });
    try {
      const data = await orderService.listVendorOrders(params);
      const list = data?.results || data?.data || data || [];
      const meta = {
        count: data?.count ?? list.length,
        page: data?.page ?? params.page ?? 1,
        pageSize: data?.page_size ?? params.page_size ?? 20,
        hasNext: !!data?.next,
      };
      set({
        vendorOrders: list,
        vendorOrdersMeta: meta,
        vendorOrdersParams: params,
      });
      return list;
    } catch (err) {
      set({ vendorError: err.message || 'Failed to load vendor orders' });
      throw err;
    } finally {
      set({ vendorLoading: false });
    }
  },

  fetchVendorOrder: async (orderNumber) => {
    try {
      const data = await orderService.getVendorOrder(orderNumber);
      set({ vendorCurrentOrder: data });
      return data;
    } catch (err) {
      set({ vendorError: err.message || 'Failed to load vendor order' });
      throw err;
    }
  },

  updateItemStatus: async (itemId, payload) => {
    try {
      const data = await orderService.updateVendorItemStatus(itemId, payload);
      // Patch the item inside vendorCurrentOrder if present.
      const cur = get().vendorCurrentOrder;
      if (cur) {
        const items = (cur.items || []).map((i) =>
          i.id === itemId
            ? {
                ...i,
                item_status: payload.status,
                ...(payload.tracking_number
                  ? { tracking_number: payload.tracking_number }
                  : {}),
              }
            : i
        );
        set({ vendorCurrentOrder: { ...cur, items } });
      }
      // Mirror in the list view: the vendor orders page renders flat
      // item rows from vendorOrders (not vendorCurrentOrder). Without
      // this refetch the dropdown keeps showing the previous status
      // even though the API call succeeded.
      await get().fetchVendorOrders(get().vendorOrdersParams || {});
      return data;
    } catch (err) {
      set({ vendorError: err.message || 'Failed to update item status' });
      throw err;
    }
  },
}));

export default useOrderStore;