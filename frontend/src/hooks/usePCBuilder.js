// usePCBuilder — Zustand store for the build in the PC Builder.
//
// The build is kept in localStorage, so it survives a reload and visitors
// can use the builder. Somebody signed in can save it, which gives it a
// `buildId`. After every change the API checks the parts, and its answer
// brings fresh product cards along: prices change and products are taken
// off sale while a build sits in the browser.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { useAuthStore } from '@context/useAuthStore';
import { compatibilityService } from '@services/compatibilityService';
import { BUILD_STORAGE_KEY, DEFAULT_BUILD_NAME, SLOT_KEYS, getSlot } from '@utils/pcSlots';

const CHECK_DELAY = 500;

const EMPTY = Object.freeze({
  name: DEFAULT_BUILD_NAME,
  /** `{ slotKey: product card }`; a slot without a part has no key. */
  parts: {},
  /** The saved copy on the server, and whose it is. */
  buildId: null,
  ownerId: null,
  /** Put together before signing in: saved to the account afterwards. */
  startedAsGuest: false,

  results: [],
  wattage: null,
  totalPrice: '0',
  /** Labels of the slots whose part was dropped because it went off sale. */
  dropped: [],
  isChecking: false,
  isSaving: false,
  error: null,
  lastSavedAt: null,
});

const filled = (slots = {}) =>
  Object.fromEntries(
    SLOT_KEYS.filter((key) => slots?.[key]?.id).map((key) => [key, slots[key]]),
  );

/** Every slot with its product id, null when empty: slots that aren't sent stay as they are. */
const toIds = (parts) =>
  Object.fromEntries(SLOT_KEYS.map((key) => [key, parts[key]?.id ?? null]));

let checkTimer = null;
let checkNumber = 0;

export const usePCBuilder = create(
  persist(
    (set, get) => ({
      ...EMPTY,

      /** Put a part in a slot, or pass null to empty it. */
      setSlot: (slotKey, product) => {
        const parts = { ...get().parts };
        if (product) parts[slotKey] = product;
        else delete parts[slotKey];
        const isGuest = !useAuthStore.getState().isAuthenticated;
        set({ parts, dropped: [], startedAsGuest: get().startedAsGuest || isGuest });
        clearTimeout(checkTimer);
        checkTimer = setTimeout(get().check, CHECK_DELAY);
      },

      setName: (name) => set({ name: name.trim().slice(0, 120) || DEFAULT_BUILD_NAME }),

      /** Ask the API whether the parts fit. */
      check: async () => {
        clearTimeout(checkTimer);
        checkNumber += 1;
        const number = checkNumber;
        const { parts } = get();
        if (Object.keys(parts).length === 0) {
          const { results, wattage, totalPrice } = EMPTY;
          set({ results, wattage, totalPrice, isChecking: false, error: null });
          return;
        }
        set({ isChecking: true, error: null });
        try {
          const answer = await compatibilityService.checkBuild(toIds(parts));
          if (number !== checkNumber) return; // the build has changed since
          const dropped = Object.keys(parts).filter((key) => !answer.slots[key]);
          set({
            parts: filled(answer.slots),
            dropped: [...get().dropped, ...dropped.map((key) => getSlot(key).label)],
            results: answer.results,
            wattage: answer.wattage,
            totalPrice: answer.total_price,
            isChecking: false,
          });
        } catch (err) {
          if (number !== checkNumber) return;
          set({
            isChecking: false,
            results: [],
            wattage: null,
            error: err.response?.data?.error?.message || 'Could not reach the server.',
          });
        }
      },

      /** Save to the account. `extra` may hold `is_public`. */
      saveBuild: async (extra = {}) => {
        const { user } = useAuthStore.getState();
        const { name, parts, buildId, ownerId } = get();
        const payload = { name, slots: toIds(parts), ...extra };
        set({ isSaving: true });
        try {
          let build = null;
          if (buildId && ownerId === user.id) {
            try {
              build = await compatibilityService.updateBuild(buildId, payload, {
                suppressToast: true,
              });
            } catch (err) {
              // Deleted in the meantime: save it as a new one.
              if (err.response?.status !== 404) throw err;
            }
          }
          build ??= await compatibilityService.createBuild(payload, { suppressToast: true });
          set({
            buildId: build.id,
            ownerId: user.id,
            startedAsGuest: false,
            lastSavedAt: new Date().toISOString(),
          });
          return build;
        } finally {
          set({ isSaving: false });
        }
      },

      /** Continue with a saved build of this account. */
      loadBuild: (build) => {
        const { user } = useAuthStore.getState();
        get().clearAll();
        set({
          name: build.name,
          parts: filled(build.slots),
          buildId: build.id,
          ownerId: user.id,
        });
        get().check();
      },

      /** Start a new build with the parts of somebody else's. */
      copyBuild: (build) => {
        get().clearAll();
        set({ name: build.name, parts: filled(build.slots) });
        get().check();
      },

      clearAll: () => {
        clearTimeout(checkTimer);
        checkNumber += 1; // ignore an answer that is still on its way
        set(EMPTY);
      },
    }),
    {
      name: BUILD_STORAGE_KEY,
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ name, parts, buildId, ownerId, startedAsGuest }) => ({
        name,
        parts,
        buildId,
        ownerId,
        startedAsGuest,
      }),
      // Version 1 kept product ids only; the first check fills in the rest.
      migrate: (old, version) => {
        if (version >= 2) return old;
        const parts = Object.fromEntries(
          Object.entries(old?.slots ?? {})
            .filter(([key, id]) => id && SLOT_KEYS.includes(key))
            .map(([key, id]) => [key, { id, name: 'Loading…' }]),
        );
        return { name: old?.name || DEFAULT_BUILD_NAME, parts };
      },
    },
  ),
);

export default usePCBuilder;
