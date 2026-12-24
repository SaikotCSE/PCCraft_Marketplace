import api from '@services/axiosInstance';
import { unwrap } from '@services/envelope';

export const categoryService = {
  tree: () => api.get('/categories/').then(unwrap),
  detail: (slug) => api.get(`/categories/${slug}/`).then(unwrap),
};

export default categoryService;
