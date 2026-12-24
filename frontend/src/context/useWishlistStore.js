// useWishlistStore — Zustand store for saved products.
//
// Works like the cart (see useCartStore): server rows for a signed-in
// customer, `local-…` rows for a visitor, which move to the server on the
// first `fetch` after signing in.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { useAuthStore } from '@context/useAuthStore';
import { useCartStore } from '@context/useCartStore';
import { wishlistService } from '@services/wishlistService';
import { STORAGE_KEYS } from '@utils/constants';

const LOCAL = 'local-';
const isLocal = (item) => String(item?.id).startsWith(LOCAL);

const isCustomer = () => {
  const { isAuthenticated, role } = useAuthStore.getState();
  return isAuthenticated && role === 'customer';
};

let pushing = null;

export const useWishlistStore = create(
  persist(
    (set, get) => {
      const pushLocalRows = async () => {
        for (const item of get().items.filter(isLocal)) {
          try {
            await wishlistService.add(item.product.id, { suppressToast: true });
          } catch (err) {
            if (!err.response) throw err;
          }
          set({ items: get().items.filter((row) => row.id !== item.id) });
        }
      };

      /** Drop a row at once, then save that; put it back if that fails. */
      const dropRow = async (itemId, save) => {
        const before = get().items;
        set({ items: before.filter((item) => item.id !== itemId) });
        try {
          await save();
        } catch (err) {
          set({ items: before });
          throw err;
        }
      };

      return {
        items: [], // { id, product, is_unavailable, ... }
        isLoading: false,
        error: null,

        // ----- selectors -----
        has: (productId) => get().items.some((item) => item.product.id === productId),
        count: () => get().items.length,

        // ----- actions -----
        fetch: async () => {
          if (!isCustomer()) return get().items;
          set({ isLoading: true, error: null });
          try {
            pushing ??= pushLocalRows().finally(() => {
              pushing = null;
            });
            await pushing;
            const { items } = await wishlistService.fetch();
            set({ items });
            return items;
          } catch (err) {
            set({ error: err.message });
            throw err;
          } finally {
            set({ isLoading: false });
          }
        },

        add: async (product) => {
          if (useAuthStore.getState().isAuthenticated && !isCustomer()) {
            throw new Error('Only customer accounts have a wishlist.');
          }
          if (get().has(product.id)) return;
          const id = LOCAL + product.id;
          set({ items: [{ id, product }, ...get().items] });
          if (!isCustomer()) return;
          try {
            const row = await wishlistService.add(product.id);
            set({ items: get().items.map((item) => (item.id === id ? row : item)) });
          } catch (err) {
            set({ items: get().items.filter((item) => item.id !== id) });
            throw err;
          }
        },

        remove: async (itemId) => {
          await dropRow(itemId, async () => {
            if (!String(itemId).startsWith(LOCAL)) await wishlistService.remove(itemId);
          });
        },

        /** Save or unsave a product. Resolves to whether it is saved now. */
        toggle: async (product) => {
          const row = get().items.find((item) => item.product.id === product.id);
          if (row) await get().remove(row.id);
          else await get().add(product);
          return !row;
        },

        /** Put one of the product in the cart and drop the row. */
        moveToCart: async (item) => {
          const cart = useCartStore.getState();
          if (isLocal(item)) {
            await cart.addItem(item.product);
            await get().remove(item.id);
            return;
          }
          // The API does both in one transaction.
          await dropRow(item.id, () => wishlistService.moveToCart(item.id));
          await cart.fetch();
        },

        forgetServerRows: () => set({ items: get().items.filter(isLocal), error: null }),
      };
    },
    {
      name: STORAGE_KEYS.WISHLIST_BACKUP,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ items: state.items.filter(isLocal) }),
      merge: (persisted, current) => ({
        ...current,
        items: (persisted?.items ?? []).filter((item) => isLocal(item) && item.product),
      }),
    },
  ),
);

export default useWishlistStore;
