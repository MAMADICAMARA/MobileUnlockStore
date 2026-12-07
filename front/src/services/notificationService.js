import api from './api';

const notificationService = {
  // Aperçu cloche : 5 dernières notifications
  getPreview: () => api.get('/api/notifications/me?limit=5'),
  // Page complète avec pagination
  getMine: (page = 1, limit = 20) => api.get(`/api/notifications/me?page=${page}&limit=${limit}`),
  // Toutes les notifications (admin)
  getAll: (page = 1, limit = 50) => api.get(`/api/notifications/all?page=${page}&limit=${limit}`),
  // Marquer une notification comme lue
  markAsRead: (id) => api.put(`/api/notifications/${id}/read`),
  // Marquer toutes comme lues
  markAllAsRead: () => api.put('/api/notifications/mark-all-read'),
  // Supprimer une notification
  delete: (id) => api.delete(`/api/notifications/${id}`),
};

export default notificationService;
