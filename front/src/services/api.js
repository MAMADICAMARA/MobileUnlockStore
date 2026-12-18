// src/services/api.js — seul point de passage vers le serveur.
import axios from 'axios';

const rawUrl = import.meta.env.MODE === 'development' ? 'http://localhost:5000' : (import.meta.env.VITE_API_URL || 'http://localhost:5000');

export const API_URL = rawUrl.replace(/\/+$/, '');

const OFFLINE = 'Impossible de se connecter au serveur. Vérifiez votre connexion et réessayez.';
const UNREADABLE = 'Le serveur est momentanément indisponible. Réessayez dans un instant.';

/**
 * Erreur renvoyée à toutes les pages : `message` est toujours prêt à être affiché.
 * Les champs du serveur (code, errors, attemptsLeft…) sont recopiés dessus.
 * isNetworkError = aucune réponse : on ne sait pas si la demande a été traitée.
 */
export class ApiError extends Error {
  constructor(message, { data = {}, httpStatus = 0, response } = {}) {
    super(message);
    Object.assign(this, data);
    this.message = message;
    this.name = 'ApiError';
    this.httpStatus = httpStatus;
    this.response = response;
    this.isNetworkError = !response;
  }
}

const api = axios.create({
  baseURL: API_URL,
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers['Authorization'] = `Bearer ${token}`;
  return config;
});

// Une réponse tardive à un ancien jeton ne doit pas fermer la session ouverte depuis (autre onglet,
// mot de passe changé). Sans jeton (connexion, mot de passe oublié), il n'y a pas de session à fermer.
const sentWithCurrentToken = (config) => {
  const token = localStorage.getItem('token');
  return Boolean(token) && config?.headers?.Authorization === `Bearer ${token}`;
};

/** Session terminée par le serveur : retour à la connexion, sauf si l'on y est déjà. */
function leaveSession(target) {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  if (window.location.pathname !== '/login') window.location.href = target;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const { response } = error;
    if (!response) throw new ApiError(error.request ? OFFLINE : 'Une erreur inattendue s\'est produite. Réessayez.');

    const data = response.data && typeof response.data === 'object' ? response.data : {};
    if (response.status === 403 && data.code === 'ACCOUNT_BLOCKED') {
      sessionStorage.setItem('blockedMessage', data.message || '');
      leaveSession('/login?blocked=1');
    } else if (response.status === 503 && data.code === 'MAINTENANCE_MODE') {
      sessionStorage.setItem('maintenanceMessage', data.message || '');
      if (window.location.pathname !== '/maintenance') window.location.href = '/maintenance';
    } else if (response.status === 401 && sentWithCurrentToken(error.config)) {
      leaveSession('/login');
    }
    throw new ApiError(data.message || data.error || UNREADABLE, { data, httpStatus: response.status, response });
  },
);

export default api;
