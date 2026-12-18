// src/services/serviceService.js
import api from './api';

const serviceService = {
  /**
   * Récupère TOUS les services (limit=1000 pour éviter la pagination)
   */
  getServices: (params = {}) => {
    const queryParams = new URLSearchParams();
    if (params.category) queryParams.append('category', params.category);
    // ✅ Toujours demander tous les services sans pagination
    queryParams.append('limit', '1000');
    queryParams.append('page', '1');
    const url = `/api/services?${queryParams.toString()}`;
    return api.get(url);
  },

  getServiceById: (id) => api.get(`/api/services/${id}`),

  getPublishedCatalog: (params = {}) => {
    const q = new URLSearchParams();
    if (params.category) q.append('category', params.category);
    if (params.search)   q.append('search', params.search);
    if (params.lang)     q.append('lang', params.lang);
    return api.get(`/api/catalog/public${q.toString() ? `?${q.toString()}` : ''}`);
  },

  placeOrder: (orderData) => api.post('/api/orders', orderData),

};

export default serviceService;

export const getPopularServices = () => api.get('/api/services/popular');
export const getRecentServices  = () => api.get('/api/services/recent');
export const getPublicStats     = () => api.get('/api/services/stats');
