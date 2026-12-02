import api from './api';

const faqService = {
  getAll:    ()          => api.get('/api/faq'),
  create:    (data)      => api.post('/api/faq', data),
  update:    (id, data)  => api.put(`/api/faq/${id}`, data),
  remove:    (id)        => api.delete(`/api/faq/${id}`),
};

export default faqService;
