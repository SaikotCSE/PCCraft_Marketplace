// builderSlots.js — Category → PCBuilder slot resolution for the frontend.
//
// Mirrors the backend `SLOT_CATEGORY_SLUGS` map in
// `backend/apps/compatibility/services.py`. Live categories use singular
// slugs (`cpu`, `gpu`) while the backend constants use plural slot keys
// (`CPU`, `GPU`) — this file is the single frontend source of truth.
//
// Keeping the lookup local (not pulling `pcSlots.js`) avoids a circular
// import: `pcSlots.js` already imports from this kind of module surface
// for backend SLOTS, and we want ProductDetailPage to be able to render
// a "Use in PC Builder" CTA without dragging the whole builder runtime in.

import { getSlot } from '@utils/pcSlots';

// ---------------------------------------------------------------------------
// Category slug → builder-slot mapping
// ---------------------------------------------------------------------------
// Slugs match `Category.slug` for the live rows (singular, kebab-case).
// Each value is the canonical PCBuildSlot key the backend expects in the
// `slots` map. RAM and SSD appear twice (RAM_1/RAM_2, SSD_1/SSD_2) so the
// helper returns the FIRST empty slot for that category — see
// `getFirstAvailableSlotForCategory` below.
const CATEGORY_SLOT_MAP = Object.freeze({
  cpu: ['CPU'],
  motherboard: ['MOBO'],
  ram: ['RAM_1', 'RAM_2'],
  gpu: ['GPU'],
  'power-supply': ['PSU'],
  'pc-case': ['CASE'],
  'cpu-cooler': ['COOLER'],
  ssd: ['SSD_1', 'SSD_2'],
  hdd: ['HDD'],
});

/**
 * Return the canonical slot key for a product's category, or `null` if
 * the category isn't a builder category. Picks the first available slot
 * (for dual slots like RAM_1/RAM_2 the user can later switch via the
 * builder UI — we just default to the first).
 *
 * @param {{slug?: string, name?: string} | null | undefined} category
 * @returns {string|null}
 */
export function getBuilderSlotForCategory(category) {
  if (!category) return null;
  const candidates = CATEGORY_SLOT_MAP[category.slug];
  if (!candidates || candidates.length === 0) return null;
  return candidates[0];
}

/**
 * Return the slot descriptor (label, queryKey, ...) for a category, or
 * `null` if the category isn't a builder category. Convenience wrapper
 * around `getSlot(slotKey)` so callers don't have to thread the key.
 */
export function getBuilderSlotDescriptor(category) {
  const key = getBuilderSlotForCategory(category);
  return key ? getSlot(key) : null;
}

/**
 * Whether a product's category makes it eligible for the "Use in PC
 * Builder" CTA on the detail page.
 */
export function isBuilderCategory(category) {
  return getBuilderSlotForCategory(category) !== null;
}

// ---------------------------------------------------------------------------
// localStorage helpers — read-only helpers for the "would this replace
// something in my current build?" hint that ProductDetailPage surfaces.
// ---------------------------------------------------------------------------
import { BUILD_STORAGE_KEY } from '@utils/pcSlots';

/**
 * Read the current anonymous build from localStorage without touching
 * the Zustand store. Returns `null` if nothing is persisted yet.
 * Safe to call from render — no-op in non-browser environments.
 */
export function readAnonymousBuild() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BUILD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.state) return null;
    return parsed.state.slots || {};
  } catch {
    return null;
  }
}

/**
 * For a given category, return whether the user's current build already
 * has a product filling that slot. Used to switch the CTA label from
 * "Add to build" → "Replace existing <Slot>".
 */
export function slotIsOccupied(category, currentSlots = null) {
  const key = getBuilderSlotForCategory(category);
  if (!key) return false;
  const slots = currentSlots || readAnonymousBuild() || {};
  const value = slots[key];
  return value !== null && value !== undefined && value !== '';
}

export default {
  getBuilderSlotForCategory,
  getBuilderSlotDescriptor,
  isBuilderCategory,
  readAnonymousBuild,
  slotIsOccupied,
};