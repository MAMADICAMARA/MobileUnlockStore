import api from './api';

export const getMyActivity = (params = {}) =>
  api.get('/api/activity/me', { params });

export const getAllActivity = (params = {}) =>
  api.get('/api/activity', { params });

export const getUserActivity = (userId, params = {}) =>
  api.get(`/api/activity/user/${userId}`, { params });
