// useCompareStore — the products somebody picked to compare. Kept in this
// browser. The API compares two to four products of one category.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { STORAGE_KEYS } from '@utils/constants';

export const MAX_COMPARED = 4;

/** What the bar and the page need; prices would go stale. */
const summary = ({ id, slug, name, category, primary_image }) => ({
  id,
  slug,
  name,
  category: { slug: category?.slug, name: category?.name },
  primary_image,
});

export const useCompareStore = create(
  persist(
    (set, get) => ({
      items: [],

      has: (id) => get().items.some((item) => item.id === id),

      /** Add a product, or take it out. @returns {string|null} why it couldn't be added */
      toggle: (product) => {
        const { items } = get();
        if (get().has(product.id)) {
          set({ items: items.filter((item) => item.id !== product.id) });
          return null;
        }
        const kind = items[0]?.category;
        if (kind && kind.slug !== product.category?.slug) {
          return `You are comparing products from “${kind.name}”. Clear them to start a new comparison.`;
        }
        if (items.length >= MAX_COMPARED) {
          return `You can compare up to ${MAX_COMPARED} products.`;
        }
        set({ items: [...items, summary(product)] });
        return null;
      },

      /** Show exactly these, e.g. after opening somebody's link. */
      replace: (products) => set({ items: products.slice(0, MAX_COMPARED).map(summary) }),

      clear: () => set({ items: [] }),
    }),
    { name: STORAGE_KEYS.COMPARE, partialize: ({ items }) => ({ items }) },
  ),
);

export default useCompareStore;
