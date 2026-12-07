import api from './api';

const forumService = {
  // ── Public ──────────────────────────────────────────────────────────────
  getCategories:          ()                     => api.get('/api/forum/categories'),
  getCategoryThreads:     (slug, params = {})    => api.get(`/api/forum/categories/${slug}/threads`, { params }),
  getThread:              (id, params = {})      => api.get(`/api/forum/threads/${id}`, { params }),

  // ── Auth requis ──────────────────────────────────────────────────────────
  createThread:           (data)                 => api.post('/api/forum/threads', data),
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
