// useTableFilters — search, status, dates, sorting and page of a table whose
// filtering the API does.
//
// They live in the address, so a reload keeps them, and so does coming back
// from a row that was opened.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useDebounce } from '@hooks/useDebounce';

const NONE = { search: '', status: '', dateFrom: '', dateTo: '', oldestFirst: false };
// Shorter names for the address; other filters go by their own.
const IN_URL = { dateFrom: 'from', dateTo: 'to', oldestFirst: 'oldest' };

/** @param {object} [initial]  Filters to start with, and more of them by name. */
export function useTableFilters(initial) {
  const [defaults] = useState({ ...NONE, ...initial });
  const [query, setQuery] = useSearchParams();

  const stored = Object.fromEntries(
    Object.entries(defaults).map(([name, fallback]) => {
      const value = query.get(IN_URL[name] ?? name);
      if (value === null) return [name, fallback];
      return [name, typeof fallback === 'boolean' ? value === '1' : value];
    }),
  );
  const page = Math.max(1, Number.parseInt(query.get('page'), 10) || 1);

  const write = useCallback(
    (patch) =>
      setQuery(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [name, value] of Object.entries(patch)) {
            const key = IN_URL[name] ?? name;
            const isDefault = value === (name === 'page' ? 1 : defaults[name]);
            if (isDefault) next.delete(key);
            else next.set(key, value === true ? '1' : String(value));
          }
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
    [setQuery, defaults],
  );

  // What is being typed. It reaches the address, and the API, once the typing stops.
  const [draft, setDraft] = useState(stored.search);
  const [lastSearch, setLastSearch] = useState(stored.search);
  const [written, setWritten] = useState(null); // by the effect below
  if (stored.search !== lastSearch) {
    setLastSearch(stored.search);
    setWritten(null);
    if (stored.search !== written) setDraft(stored.search); // changed by a link
  }
  const typed = useDebounce(draft.trim(), 300);
  useEffect(() => {
    if (typed === draft.trim() && typed !== stored.search) {
      setWritten(typed);
      write({ search: typed, page: 1 });
    }
    // Only when the typing stops: a link that changes the address wins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  const filters = { ...stored, search: draft };

  return {
    filters,
    set: ({ search, ...patch }) => {
      if (search !== undefined) setDraft(search);
      if (Object.keys(patch).length > 0) write({ ...patch, page: 1 });
    },
    page,
    setPage: (next) => write({ page: next }),
    clear: () => {
      setDraft(defaults.search);
      setWritten(defaults.search);
      write({ ...defaults, page: 1 });
    },
    isFiltered: Boolean(
      filters.search || filters.status || filters.dateFrom || filters.dateTo,
    ),
    /** Query parameters for the API. */
    params: {
      search: stored.search || undefined,
      status: stored.status || undefined,
      date_from: stored.dateFrom || undefined,
      date_to: stored.dateTo || undefined,
      ordering: stored.oldestFirst ? 'created_at' : undefined,
      page,
    },
  };
}

export default useTableFilters;
