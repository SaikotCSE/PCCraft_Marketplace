// pcSlots.js — canonical PC Builder slot definitions (spec §2.10).
//
// This is the single source of truth for the 11 builder slots. Every other
// frontend file reads from here. Renaming a slot is a breaking change — keep
// the keys aligned with `PCBuildSlot`, and `queryKey` with `SLOT_QUERY_KEYS`,
// in the backend's `apps/compatibility`.
//
// Each slot entry carries:
//   key           — builder-slot identifier used in slot maps and URLs
//                   (matches the `PCBuildItem.slot` enum on the backend).
//   label         — human-readable name shown in SlotCard / modal header.
//   categoryName  — exact `Category.name` (display, also matches the
//                   `category_a` / `category_b` strings emitted in
//                   `CompatibilityResult` rows).
//   categorySlug  — exact `Category.slug` of the products that fit in it.
//   queryKey      — URL query parameter name expected by the backend
//                   `GET /api/v1/compatibility/products/{slot}/` endpoint.
//   specKeys      — spec field names this slot cares about (used by
//                   WattageDisplay / summary chips; keep aligned with the
//                   per-category `spec_template` JSON).
//   required      — true if the slot must be filled for a build to be
//                   considered COMPLETE (see spec §2.10 "Required for
//                   Completion" column).
//
// Order here = display order in PCBuilderPage / SharedBuildPage.

export const SLOT_KEYS = Object.freeze([
  'CPU',
  'MOBO',
  'RAM_1',
  'RAM_2',
  'GPU',
  'PSU',
  'CASE',
  'COOLER',
  'SSD_1',
  'SSD_2',
  'HDD',
]);

export const SLOTS = Object.freeze([
  Object.freeze({
    key: 'CPU',
    label: 'Processor',
    categoryName: 'CPU',
    categorySlug: 'cpu',
    queryKey: 'cpu_id',
    specKeys: Object.freeze(['socket', 'tdp_w', 'cores', 'igpu']),
    required: true,
  }),
  Object.freeze({
    key: 'MOBO',
    label: 'Motherboard',
    categoryName: 'Motherboard',
    categorySlug: 'motherboard',
    queryKey: 'mobo_id',
    specKeys: Object.freeze(['socket', 'ram_type', 'max_ram_speed_mhz', 'max_ram_gb', 'form_factor']),
    required: true,
  }),
  Object.freeze({
    key: 'RAM_1',
    label: 'Memory (Slot 1)',
    categoryName: 'RAM',
    categorySlug: 'ram',
    queryKey: 'ram1_id',
    specKeys: Object.freeze(['type', 'speed_mhz', 'capacity_gb']),
    required: true,
  }),
  Object.freeze({
    key: 'RAM_2',
    label: 'Memory (Slot 2)',
    categoryName: 'RAM',
    categorySlug: 'ram',
    queryKey: 'ram2_id',
    specKeys: Object.freeze(['type', 'speed_mhz', 'capacity_gb']),
    required: false,
  }),
  Object.freeze({
    key: 'GPU',
    label: 'Graphics Card',
    categoryName: 'GPU',
    categorySlug: 'gpu',
    queryKey: 'gpu_id',
    specKeys: Object.freeze(['length_mm', 'tdp_w']),
    required: false,
  }),
  Object.freeze({
    key: 'PSU',
    label: 'Power Supply',
    categoryName: 'Power Supply',
    categorySlug: 'power-supply',
    queryKey: 'psu_id',
    specKeys: Object.freeze(['wattage', 'efficiency_rating']),
    required: true,
  }),
  Object.freeze({
    key: 'CASE',
    label: 'PC Case',
    categoryName: 'PC Case',
    categorySlug: 'pc-case',
    queryKey: 'case_id',
    specKeys: Object.freeze(['form_factors_supported', 'max_gpu_length_mm', 'max_cooler_height_mm']),
    required: true,
  }),
  Object.freeze({
    key: 'COOLER',
    label: 'CPU Cooler',
    categoryName: 'CPU Cooler',
    categorySlug: 'cpu-cooler',
    queryKey: 'cooler_id',
    specKeys: Object.freeze(['socket_support', 'height_mm', 'tdp_rating_w']),
    required: false,
  }),
  Object.freeze({
    key: 'SSD_1',
    label: 'Storage (SSD 1)',
    categoryName: 'SSD',
    categorySlug: 'ssd',
    queryKey: 'ssd1_id',
    specKeys: Object.freeze(['capacity_gb', 'interface']),
    required: false,
  }),
  Object.freeze({
    key: 'SSD_2',
    label: 'Storage (SSD 2)',
    categoryName: 'SSD',
    categorySlug: 'ssd',
    queryKey: 'ssd2_id',
    specKeys: Object.freeze(['capacity_gb', 'interface']),
    required: false,
  }),
  Object.freeze({
    key: 'HDD',
    label: 'Storage (HDD)',
    categoryName: 'HDD',
    categorySlug: 'hdd',
    queryKey: 'hdd_id',
    specKeys: Object.freeze(['capacity_gb', 'rpm']),
    required: false,
  }),
]);

// Fast lookup tables — built once at module load.
const SLOT_BY_KEY = Object.freeze(
  SLOTS.reduce((acc, slot) => {
    acc[slot.key] = slot;
    return acc;
  }, {}),
);

/**
 * Return the slot descriptor for a given key.
 * Returns `undefined` if the key is not one of the 11 canonical slots —
 * callers must handle that case (e.g. when hydrating a stale build from
 * localStorage that pre-dates a schema change).
 */
export function getSlot(key) {
  return SLOT_BY_KEY[key];
}

/**
 * Convert a `{ slotKey: productId, ... }` map to the URL query string the
 * compatible-products endpoint expects (e.g. `cpu_id=1&mobo_id=2&...`).
 * Skips empty / nullish values — backend treats missing keys as "slot
 * unfilled, do not constrain".
 */
export function buildSelectionQuery(slots = {}) {
  const params = new URLSearchParams();
  for (const slot of SLOTS) {
    const id = slots[slot.key];
    if (id !== null && id !== undefined && id !== '') {
      params.set(slot.queryKey, String(id));
    }
  }
  return params.toString();
}

/** The slots that take products of a category, e.g. both SSD slots for `ssd`. */
export const slotsForCategory = (category) =>
  SLOTS.filter((slot) => slot.categorySlug === category?.slug);

// Kinds of parts that the compatibility rules check against each other.
const PAIRS = Object.freeze([
  ['cpu', 'motherboard'],
  ['cpu', 'cpu-cooler'],
  ['motherboard', 'ram'],
  ['motherboard', 'pc-case'],
  ['gpu', 'pc-case'],
  ['cpu-cooler', 'pc-case'],
]);

/** Slots whose parts have to match a product of this category. */
export const slotsToMatch = (category) =>
  PAIRS.filter((pair) => pair.includes(category?.slug)).map((pair) => {
    const other = pair.find((slug) => slug !== category.slug);
    return SLOTS.find((slot) => slot.categorySlug === other);
  });

/**
 * The required slots — completion gate for a build (see spec §2.10
 * "Required for Completion" column). Empty required slots → build is
 * flagged INCOMPLETE in BuildSummary.
 */
export const REQUIRED_SLOT_KEYS = Object.freeze(
  SLOTS.filter((s) => s.required).map((s) => s.key),
);

/**
 * localStorage key of the build in the builder; see usePCBuilder for what
 * is stored under it.
 */
export const BUILD_STORAGE_KEY = 'pccraft_build';

export const DEFAULT_BUILD_NAME = 'My Build';

export default SLOTS;
