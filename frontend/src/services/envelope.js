// envelope — unpack the `{ success, data, meta, error }` every endpoint returns.

/** The payload of a response. */
export const unwrap = (response) => response.data?.data ?? response.data;

/**
 * One page of a list: the rows, plus the pagination block the list pages
 * need for their controls.
 * @returns {{ results: object[], pagination: {
 *   page: number, page_size: number, total_pages: number, total_items: number,
 *   has_next: boolean, has_previous: boolean } }}
 */
export const unwrapPage = (response) => {
  const results = response.data?.data ?? [];
  return {
    results,
    pagination: response.data?.meta?.pagination ?? {
      page: 1,
      page_size: results.length,
      total_pages: 1,
      total_items: results.length,
      has_next: false,
      has_previous: false,
    },
  };
};
