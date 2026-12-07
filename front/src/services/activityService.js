import api from './api';

export const getMyActivity      = (params = {}) => api.get('/api/activity/me',           { params });
export const getAllActivity      = (params = {}) => api.get('/api/activity',               { params });
export const getUserActivity    = (userId, params = {}) => api.get(`/api/activity/user/${userId}`, { params });
export const getSystemLogs      = (params = {}) => api.get('/api/activity/system',        { params });
export const getProviderLogs    = (params = {}) => api.get('/api/activity/provider-logs', { params });
