import api from './api';

const tutorialService = {
  getPublished: ()         => api.get('/api/tutorials'),

  // Délai allongé : sur une connexion lente, une image dépasse les 10 s accordées par défaut.
  adminUploadThumbnail: (file) => {
    const data = new FormData();
    data.append('image', file);
    return api.post('/api/admin/tutorials/thumbnail', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
  },

  adminGetAll:  ()         => api.get('/api/admin/tutorials'),
  adminCreate:  (data)     => api.post('/api/admin/tutorials', data),
  adminUpdate:  (id, data) => api.patch(`/api/admin/tutorials/${id}`, data),
  adminDelete:  (id)       => api.delete(`/api/admin/tutorials/${id}`),
};

export default tutorialService;
