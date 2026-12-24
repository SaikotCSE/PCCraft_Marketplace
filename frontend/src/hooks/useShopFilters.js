// useShopFilters — filters, sorting and page of a product list.
//
// They live in the address: a filtered page can be shared, and "back" undoes
// the last step. See utils/shopFilters for their names.
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { usePCBuilder } from '@hooks/usePCBuilder';
import { slotsForCategory } from '@utils/pcSlots';
import { MY_BUILD, activeFilters, withChanges, withoutFilters } from '@utils/shopFilters';

const PAGE_SIZE = 24;

/**
 * @param {object} options
 * @param {{ value: string, label: string }[]} options.sorts  the first is the default
 * @param {object} [options.fixed]  filters that aren't up to the shopper
 */
export function useShopFilters({ sorts, fixed }) {
  const [query, setQuery] = useSearchParams();
  const parts = usePCBuilder((s) => s.parts);

  // The build is in this browser only: a link that somebody shares doesn't
  // carry the parts along.
  const partIds = Object.values(parts)
    .map((part) => part.id)
    .join(',');
  const isPart = slotsForCategory({ slug: query.get('category') }).length > 0;
  const canFit = isPart && Boolean(partIds);

  const wanted = query.get('ordering');
  const ordering = sorts.some((sort) => sort.value === wanted) ? wanted : sorts[0].value;

  /** What the lists of the API are asked for. */
  const params = useMemo(() => {
    const result = new URLSearchParams(Object.entries(fixed ?? {}));
    for (const [name, value] of activeFilters(query)) {
      if (name !== 'fits') result.append(name, value);
      else if (value !== MY_BUILD && isPart) result.set(name, value);
      else if (canFit) result.set(name, partIds);
    }
    return result;
  }, [query, fixed, isPart, canFit, partIds]);

  /** The page to show, on top of `params`. */
  const paging = {
    ordering,
    page: Math.max(1, Number.parseInt(query.get('page'), 10) || 1),
    page_size: Number.parseInt(query.get('page_size'), 10) || PAGE_SIZE,
  };

  const update = useCallback(
    (changes) =>
      setQuery((current) => withChanges(current, changes), { preventScrollReset: true }),
    [setQuery],
  );
  const clear = useCallback(
    () => setQuery((current) => withoutFilters(current), { preventScrollReset: true }),
    [setQuery],
  );

  return { query, params, paging, canFit, update, clear };
}

export default useShopFilters;
