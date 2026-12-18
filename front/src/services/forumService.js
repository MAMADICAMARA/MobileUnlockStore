import api from './api';

const forumService = {
  // ── Public ──────────────────────────────────────────────────────────────
  getCategories:          ()                     => api.get('/api/forum/categories'),
  getAllThreads:          (params = {})          => api.get('/api/forum/threads', { params }),
  getCategoryThreads:     (slug, params = {})    => api.get(`/api/forum/categories/${slug}/threads`, { params }),
  getThread:              (id, params = {})      => api.get(`/api/forum/threads/${id}`, { params }),

  // ── Auth requis ──────────────────────────────────────────────────────────
  // Image comprise dans l'envoi : délai allongé pour les connexions lentes.
  createThread: ({ image, ...fields }) => {
    if (!image) return api.post('/api/forum/threads', fields);
    const data = new FormData();
    Object.entries(fields).forEach(([key, value]) => data.append(key, value));
    data.append('image', image);
    return api.post('/api/forum/threads', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
  },
  likeThread:             (id, liked)            => api.put(`/api/forum/threads/${id}/like`, { liked }),
  rateThread:             (id, stars)            => api.put(`/api/forum/threads/${id}/rating`, { stars }),
  setThreadProduct:       (id, productId)        => api.put(`/api/forum/threads/${id}/product`, { productId }),
  createReply:            (threadId, data)       => api.post(`/api/forum/threads/${threadId}/replies`, data),

  // ── Admin ────────────────────────────────────────────────────────────────
  adminGetThreads:        (params = {})          => api.get('/api/admin/forum/threads', { params }),
  adminCreateCategory:    (data)                 => api.post('/api/admin/forum/categories', data),
  adminUpdateCategory:    (id, data)             => api.patch(`/api/admin/forum/categories/${id}`, data),
  adminPinThread:         (id)                   => api.patch(`/api/admin/forum/threads/${id}/pin`),
  adminCloseThread:       (id)                   => api.patch(`/api/admin/forum/threads/${id}/close`),
  adminDeleteThread:      (id)                   => api.delete(`/api/admin/forum/threads/${id}`),
  adminDeleteReply:       (id)                   => api.delete(`/api/admin/forum/replies/${id}`),
};

export default forumService;
