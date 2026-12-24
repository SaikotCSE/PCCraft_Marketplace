// useCartStore — Zustand store for the shopping cart.
//
// Two kinds of rows, never confused with each other:
//   1. Server rows, for a signed-in customer. The API is the source of
//      truth: every change goes there first and the cart is read back.
//   2. Local rows (`id: 'local-<product id>'`), for a visitor who hasn't
//      signed in. Only these are kept in localStorage. The first `fetch`
//      after signing in adds them to the server cart.
//
// Vendors and admins have no cart.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { useAuthStore } from '@context/useAuthStore';
import { cartService } from '@services/cartService';
import { cartSubtotal } from '@utils/formatters';
import { FLAT_SHIPPING_FEE, STORAGE_KEYS, VAT_RATE } from '@utils/constants';

const LOCAL = 'local-';
const isLocal = (item) => String(item?.id).startsWith(LOCAL);

const available = (items) => items.filter((item) => !item.is_unavailable);

const totalsFor = (items, subtotal = cartSubtotal(available(items))) => {
  const tax = +(subtotal * VAT_RATE).toFixed(2);
  const shipping = subtotal > 0 ? FLAT_SHIPPING_FEE : 0;
  return {
    subtotal: +subtotal.toFixed(2),
    item_count: items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    tax,
    shipping,
    total: +(subtotal + tax + shipping).toFixed(2),
  };
};

const inStock = (product, quantity) =>
  Math.min(quantity, Math.max(1, Number(product.stock_quantity ?? quantity)));

/** 'customer', 'guest', or an error for accounts that can't shop. */
const shopper = () => {
  const { isAuthenticated, role } = useAuthStore.getState();
  if (!isAuthenticated) return 'guest';
  if (role === 'customer') return 'customer';
  throw new Error('Only customer accounts can shop. Sign in as a customer.');
};

let pushing = null;

export const useCartStore = create(
  persist(
    (set, get) => {
      const show = (items, subtotal) => set({ items, totals: totalsFor(items, subtotal) });

      /** Add the visitor's rows to the server cart, one after the other. */
      const pushLocalRows = async () => {
        for (const item of get().items.filter(isLocal)) {
          try {
            await cartService.addItem(
              { product_id: item.product.id, quantity: item.quantity },
              { suppressToast: true },
            );
          } catch (err) {
            // Offline: keep the row for the next time. Refused (sold out,
            // no longer on sale): there is nothing to keep it for.
            if (!err.response) throw err;
          }
          show(get().items.filter((row) => row.id !== item.id));
        }
      };

      /** Show a change at once, then save it; put it back if that fails. */
      const change = async (items, save) => {
        const before = get().items;
        show(items);
        try {
          await save();
        } catch (err) {
          show(before);
          throw err;
        }
        await get().fetch();
      };

      return {
        items: [],
        totals: totalsFor([]),
        isLoading: false,
        error: null,

        // ----- selectors -----
        itemCount: () => get().totals.item_count,
        subtotal: () => get().totals.subtotal,

        // ----- actions -----
        /** Read the cart back from the server; does nothing for a visitor. */
        fetch: async () => {
          const { isAuthenticated, role } = useAuthStore.getState();
          if (!isAuthenticated || role !== 'customer') return get().items;
          set({ isLoading: true, error: null });
          try {
            pushing ??= pushLocalRows().finally(() => {
              pushing = null;
            });
            await pushing;
            const cart = await cartService.fetch();
            show(cart.items, Number(cart.subtotal));
            return cart.items;
          } catch (err) {
            set({ error: err.message });
            throw err;
          } finally {
            set({ isLoading: false });
          }
        },

        /** Put `quantity` more of a product in the cart. */
        addItem: async (product, quantity = 1) => {
          if (shopper() === 'customer') {
            await cartService.addItem({ product_id: product.id, quantity });
            await get().fetch();
            return;
          }
          const id = LOCAL + product.id;
          const existing = get().items.find((item) => item.id === id);
          const row = {
            id,
            product,
            quantity: inStock(product, quantity + (existing?.quantity ?? 0)),
          };
          show([...get().items.filter((item) => item.id !== id), row]);
        },

        /**
         * Put several products in the cart, e.g. all parts of a build: one of
         * each, or as many as `quantityOf(product)` says. Resolves to the
         * products that couldn't be added.
         */
        addAll: async (products, quantityOf = () => 1) => {
          const isCustomer = shopper() === 'customer';
          const failed = [];
          for (const product of products) {
            try {
              if (isCustomer) {
                await cartService.addItem(
                  { product_id: product.id, quantity: quantityOf(product) },
                  { suppressToast: true },
                );
              } else {
                await get().addItem(product, quantityOf(product));
              }
            } catch {
              failed.push(product);
            }
          }
          await get().fetch();
          return failed;
        },

        updateQty: async (itemId, quantity) => {
          if (quantity < 1) return get().removeItem(itemId);
          // Without its `item_total` a row is priced by unit and quantity.
          const items = get().items.map((item) =>
            item.id === itemId ? { ...item, quantity, item_total: undefined } : item,
          );
          if (String(itemId).startsWith(LOCAL)) return show(items);
          return change(items, () => cartService.updateQty(itemId, quantity));
        },

        removeItem: async (itemId) => {
          const items = get().items.filter((item) => item.id !== itemId);
          if (String(itemId).startsWith(LOCAL)) return show(items);
          return change(items, () => cartService.removeItem(itemId));
        },

        clear: async () => {
          if (shopper() === 'guest') return show([]);
          return change([], () => cartService.clear());
        },

        /** After signing out: the server rows belong to that account. */
        forgetServerRows: () => {
          show(get().items.filter(isLocal));
          set({ error: null });
        },
      };
    },
    {
      name: STORAGE_KEYS.CART_BACKUP,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ items: state.items.filter(isLocal) }),
      merge: (persisted, current) => {
        const items = (persisted?.items ?? []).filter((item) => isLocal(item) && item.product);
        return { ...current, items, totals: totalsFor(items) };
      },
    },
  ),
);

export default useCartStore;
