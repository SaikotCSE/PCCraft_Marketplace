import api from '@services/axiosInstance';
import { unwrap, unwrapPage } from '@services/envelope';

export const searchService = {
  /**
   * Products for the words in `search`, with the filters of `/products/`.
   * `corrected` is the spelling that was used when nothing matched as typed.
   * @param {URLSearchParams} params
   */
  products: (params) => {
    const query = new URLSearchParams(params);
    query.set('q', query.get('search'));
    query.delete('search');
    return api.get('/search/', { params: query }).then((response) => ({
      ...unwrapPage(response),
      corrected: response.data.meta.corrected_query,
    }));
  },

  /**
   * Up to five products, with picture and price, and three categories whose
   * names have these words.
   * @param {string} q
   */
  suggestions: (q) =>
    api.get('/search/suggestions/', { params: { q }, suppressToast: true }).then(unwrap),

  /**
   * Top-N most-frequent queries with non-zero results in the last 7 days.
   * Used by the search results empty state.
   */
  trending: () => api.get('/search/trending/').then(unwrap),

  /**
   * Trending products shown in the empty-state of the search results
   * page when the user's query returns zero matches (Module 11 §11.1
   * frontend: "suggested categories or trending products below").
   */
  trendingProducts: (limit = 8) =>
    api.get('/search/trending-products/', { params: { limit } }).then(unwrap),
};

export default searchService;
