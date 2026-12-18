// src/services/systemService.js
import api from './api';

const systemService = {
  // ✅ Endpoint public — fonctionne même sans être connecté
  getStatus: () => api.get('/api/system/status'),

  // ✅ Admin uniquement
  setMaintenance: (enabled, message) =>
    api.put('/api/system/maintenance', { enabled, message }),

  // ✅ Admin uniquement — active / désactive le forum public
  setForum: (enabled) =>
    api.put('/api/system/forum', { enabled }),

  // ✅ Admin uniquement — affiche / masque les tutoriels publics
  setTutorials: (enabled) =>
    api.put('/api/system/tutorials', { enabled }),
};

export default systemService;