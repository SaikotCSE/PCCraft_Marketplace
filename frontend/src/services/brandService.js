import api from '@services/axiosInstance';
import { unwrap } from '@services/envelope';

export const brandService = {
  list: () => api.get('/brands/').then(unwrap),
  detail: (slug) => api.get(`/brands/${slug}/`).then(unwrap),
};

export default brandService;
