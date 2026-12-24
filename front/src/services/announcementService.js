import api from './api';

const announcementService = {
  // Client connecté : l'annonce à afficher (ou null), puis sa fermeture
  current: ()                 => api.get('/api/announcements/current'),
  dismiss: (id, revision)     => api.post(`/api/announcements/${id}/dismiss`, { revision }),

  // Administration
  adminList:   ()             => api.get('/api/admin/announcements'),
  adminCreate: (data)         => api.post('/api/admin/announcements', data),
  adminUpdate: (id, data)     => api.patch(`/api/admin/announcements/${id}`, data),
  adminDelete: (id)           => api.delete(`/api/admin/announcements/${id}`),
  // Délai allongé : sur une connexion lente, une image dépasse les 10 s accordées par défaut.
  adminUploadImage: (file) => {
    const data = new FormData();
    data.append('image', file);
    return api.post('/api/admin/announcements/image', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
  },
};

export default announcementService;
