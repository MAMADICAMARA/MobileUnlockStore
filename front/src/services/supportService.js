// src/services/supportService.js
import api from './api';

const supportService = {
  createTicket:  (data)        => api.post('/api/support/tickets', data),
  getTickets:    ()            => api.get('/api/support/tickets'),
  getTicket:     (id)          => api.get(`/api/support/tickets/${id}`),
  replyToTicket: (id, message) => api.post(`/api/support/tickets/${id}/messages`, { message }),
};

export default supportService;
