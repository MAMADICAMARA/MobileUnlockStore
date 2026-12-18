// src/services/licenseService.js
import api from './api';

/**
 * Service pour gérer les opérations liées aux licences logicielles.
 */
const licenseService = {
  getLicenses: () => api.get('/api/licenses/my-licenses'),
  getResults:  () => api.get('/api/licenses/my-results'),
};

export default licenseService;
