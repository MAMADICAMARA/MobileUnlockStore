// src/services/authService.js
import api from './api';

const authService = {
  login: (credentials) => api.post('/api/auth/login', credentials),
  register: (userData) => api.post('/api/auth/register', userData),
  verifyEmail: (verificationId, code) => api.post('/api/auth/verify-email', { verificationId, code }),
  // Mot de passe oublié : le lien reçu par e-mail porte un jeton à usage unique.
  forgotPassword: (email) => api.post('/api/auth/forgot-password', { email }),
  resetPassword: (token, password) => api.post('/api/auth/reset-password', { token, password }),
};

export default authService;
