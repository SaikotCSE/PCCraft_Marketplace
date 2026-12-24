// shopFilters — the filters of a product list, as the address holds them.
//
// The names are the ones of `GET /products/`, so what the address says can be
// sent on as it is:
//   ?category=motherboard&spec__socket=AM5&spec__socket=AM4&max_price=30000
//
// `brand` takes several slugs with commas between them, a spec is repeated.
import { formatPrice } from '@utils/formatters';

export const SPEC = 'spec__';

/** `fits=build` is about the PC Builder here, `fits=<product id>` about one part. */
export const MY_BUILD = 'build';

/** Filters that are on or off. */
export const TOGGLES = Object.freeze({
  in_stock: 'In stock',
  on_sale: 'On sale',
  featured: 'Featured',
});

const FILTERS = new Set([
  'category', 'brand', 'search', 'min_price', 'max_price', 'min_rating', 'fits',
  ...Object.keys(TOGGLES),
]);

const isFilter = (name) => FILTERS.has(name) || name.startsWith(SPEC);

/** The filters that are set, as `[name, value]` pairs. */
export const activeFilters = (query) =>
  [...query].filter(([name, value]) => isFilter(name) && value.trim());

/** @returns {string[]} what is chosen for a filter that takes several values */
export const valuesOf = (query, name) =>
  query
    .getAll(name)
    .flatMap((value) => (name === 'brand' ? value.split(',') : value))
    .filter(Boolean);

export const without = (values, value) => values.filter((one) => one !== value);

/**
 * The address after a change. A list sets several values, and an empty value
 * takes the filter out. Whatever changes the results starts again at page 1.
 */
export const withChanges = (query, changes) => {
  const next = new URLSearchParams(query);
  if ('category' in changes) {
    // Another category has other specs.
    for (const name of [...next.keys()]) if (name.startsWith(SPEC)) next.delete(name);
  }
  if (!('page' in changes)) next.delete('page');
  for (const [name, value] of Object.entries(changes)) {
    next.delete(name);
    const values = name === 'brand' ? [[value].flat().join(',')] : [value].flat();
    for (const one of values) if (one) next.append(name, String(one));
  }
  return next;
};

/** The address without any filter; sorting and the words searched for stay. */
export const withoutFilters = (query) => {
  const next = new URLSearchParams(query);
  for (const [name] of activeFilters(query)) next.delete(name);
  next.delete('page');
  return next;
};

/** A spec value the way people read it. */
export const showSpec = (value) => {
  if (value === true || value === 'true') return 'Yes';
  if (value === false || value === 'false') return 'No';
  return Array.isArray(value) ? value.join(', ') : String(value);
};

const range = (from, to, show) => {
  if (from && to) return `${show(from)} – ${show(to)}`;
  return from ? `from ${show(from)}` : `up to ${show(to)}`;
};

/**
 * One label for each filter that is set, with the change that takes it out.
 *
 * @param {URLSearchParams} query
 * @param {object} names
 * @param {object} [names.category]   the chosen node of the category tree
 * @param {object} [names.brands]     `{ slug: name }`
 */
export const filterChips = (query, { category, brands = {} } = {}) => {
  const chips = [];
  const add = (label, changes) => chips.push({ label, changes });

  const search = query.get('search');
  if (search) add(`“${search}”`, { search: '' });
  if (query.get('category')) add(category?.name ?? query.get('category'), { category: '' });
  if (query.get('fits')) {
    const isBuild = query.get('fits') === MY_BUILD;
    add(isBuild ? 'Fits my build' : 'Fits the part you came from', { fits: '' });
  }

  const chosen = valuesOf(query, 'brand');
  for (const slug of chosen) add(brands[slug] ?? slug, { brand: without(chosen, slug) });

  const [min, max] = [query.get('min_price'), query.get('max_price')];
  if (min || max) add(range(min, max, formatPrice), { min_price: '', max_price: '' });
  if (query.get('min_rating')) add(`${query.get('min_rating')}★ and up`, { min_rating: '' });

  const labels = Object.fromEntries(
    (category?.spec_template ?? []).map((field) => [field.key, field.label || field.key]),
  );
  const specs = new Set(
    activeFilters(query)
      .filter(([name]) => name.startsWith(SPEC))
      .map(([name]) => name.replace(/__[gl]te$/, '')),
  );
  for (const name of specs) {
    const label = labels[name.slice(SPEC.length)];
    if (!label) continue; // not a spec of this category; the API ignores it too
    const values = valuesOf(query, name);
    for (const value of values) {
      add(`${label}: ${showSpec(value)}`, { [name]: without(values, value) });
    }
    const [from, to] = [query.get(`${name}__gte`), query.get(`${name}__lte`)];
    if (from || to) {
      add(`${label}: ${range(from, to, String)}`, { [`${name}__gte`]: '', [`${name}__lte`]: '' });
    }
  }

  for (const [name, label] of Object.entries(TOGGLES)) {
    if (query.get(name)) add(label, { [name]: '' });
  }
  return chips;
};
