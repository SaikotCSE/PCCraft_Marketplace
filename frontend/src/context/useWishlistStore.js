// useWishlistStore — Zustand store for saved products.
//
// Same dual-mode pattern as the cart: anonymous users get a local-only
// wishlist that syncs on login; authenticated users go through the API.
// We store only product IDs locally (no stale price/title snapshots) and
// resolve display fields at render time via productService.detail.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { wishlistService } from '@services/wishlistService';
import { STORAGE_KEYS } from '@utils/constants';

export const useWishlistStore = create(
  persist(
    (set, get) => ({
      productIds: [],
      items: [], // hydrated server rows: { id, product: { id, slug, ... } }
      isLoading: false,
      error: null,

      // ----- selectors -----
      has: (productId) => get().productIds.includes(productId),
      count: () => get().productIds.length,

      // ----- local mutators -----
      addLocal: (productId) => {
        if (get().productIds.includes(productId)) return;
        set({ productIds: [...get().productIds, productId] });
      },

      removeLocal: (productId) => {
        set({ productIds: get().productIds.filter((id) => id !== productId) });
      },

      toggleLocal: (productId) => {
        if (get().has(productId)) get().removeLocal(productId);
        else get().addLocal(productId);
      },

      clearLocal: () => set({ productIds: [], items: [] }),

      // ----- server sync -----
      fetch: async () => {
        set({ isLoading: true, error: null });
        try {
          const data = await wishlistService.fetch();
          const payload = data?.data || data;
          const items = payload?.items || payload?.results || [];
          const productIds = items.map((i) => i.product?.id ?? i.product_id).filter(Boolean);
          set({ items, productIds });
          return items;
        } catch (err) {
          set({ error: err.message });
          throw err;
        } finally {
          set({ isLoading: false });
        }
      },

      add: async (productId) => {
        get().addLocal(productId);
        try {
          await wishlistService.add(productId);
        } catch (err) {
          get().removeLocal(productId);
          throw err;
        }
      },

      remove: async (productId) => {
        // Idempotent: if the product isn't in the local cache, there's
        // nothing to remove server-side either (previous click already
        // succeeded, or the user is anonymous and never had it). Skip the
        // network call instead of 404-ing on an already-deleted row, which
        // would surface as a "Wishlist item not found" toast.
        const item = get().items.find((i) => (i.product?.id ?? i.product_id) === productId);
        if (!item?.id) {
          // Still wipe from local productIds in case the items cache is
          // stale and the user re-clicks.
          get().removeLocal(productId);
          return false;
        }
        const rowId = item.id;
        // Optimistic: drop from both productIds AND items so a second click
        // can't find the row and re-fire the DELETE.
        set({
          items: get().items.filter((i) => i.id !== rowId),
          productIds: get().productIds.filter((id) => id !== productId),
        });
        try {
          await wishlistService.remove(rowId);
          return true;
        } catch (err) {
          // Rollback: re-insert the row so the UI reflects server state.
          set({ items: [...get().items, item] });
          get().addLocal(productId);
          throw err;
        }
      },

      toggle: async (productId) => {
        if (get().has(productId)) return get().remove(productId);
        return get().add(productId);
      },

      /**
       * Move a wishlist item into the cart. Backend removes the wishlist
       * row in the same transaction; we refresh both stores so the UI
       * badges stay in sync.
       */
      moveToCart: async (itemId, quantity = 1) => {
        const snapshot = { items: get().items, productIds: get().productIds };
        // optimistic: drop the row locally
        set({
          items: get().items.filter((i) => i.id !== itemId),
          productIds: get().productIds.filter((id) => id !== snapshot.items.find((i) => i.id === itemId)?.product?.id),
        });
        try {
          await wishlistService.moveToCart(itemId, quantity);
          await get().fetch();
          return true;
        } catch (err) {
          set(snapshot);
          throw err;
        }
      },

      syncAnonymousToServer: async () => {
        const local = get().productIds;
        if (!local.length) return;
        for (const id of local) {
          try {
            // `suppressToast: true` keeps archived / invalid product ids
            // from spamming the user with toasts during background sync.
            await wishlistService.add(id, { suppressToast: true });
          } catch {
            // ignore duplicates / stock errors
          }
        }
        get().clearLocal();
        await get().fetch();
      },

      reset: () => set({ productIds: [], items: [], error: null }),
    }),
    {
      name: STORAGE_KEYS.WISHLIST_BACKUP || 'pccraft-wishlist-backup',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ productIds: state.productIds }),
    }
  )
);

export default useWishlistStore;
