// src/services/orderService.js
import api from './api';

const orderService = {

  // ─── ROUTES CLIENTS ───────────────────────────────────────────────────────

  // Passer une commande
  placeOrder: (orderData) => api.post('/api/orders', orderData),

  // Commandes de l'utilisateur connecté
  getMyOrders: (params = {}) => {
    const q = new URLSearchParams();
    if (params.category) q.append('category', params.category);
    if (params.status)   q.append('status',   params.status);
    if (params.page)     q.append('page',      params.page);
    if (params.limit)    q.append('limit',     params.limit);
    const qs = q.toString();
    return api.get(`/api/orders/my${qs ? `?${qs}` : ''}`);
  },

  // Alias pour rétrocompatibilité
  getOrders:  ()         => orderService.getMyOrders(),
  getHistory: (p = {})   => orderService.getMyOrders(p),

  // Détail d'une commande (client)
  getOrderById: (orderId) => api.get(`/api/orders/${orderId}`),

  // ─── ROUTES ADMIN ─────────────────────────────────────────────────────────

  // Toutes les commandes (admin)
  getAllOrders: (params = {}) => {
    const q = new URLSearchParams();
    if (params.status)   q.append('status',   params.status);
    if (params.page)     q.append('page',      params.page);
    if (params.limit)    q.append('limit',     params.limit);
    if (params.search)   q.append('search',    params.search);
    if (params.category) q.append('category',  params.category);
    if (params.dateFrom) q.append('dateFrom',  params.dateFrom);
    if (params.dateTo)   q.append('dateTo',    params.dateTo);
    const qs = q.toString();
    return api.get(`/api/admin/orders${qs ? `?${qs}` : ''}`);
  },

  // ✅ FIX M-14 : route réelle dans orderRoutes.js
  // AVANT : GET /api/admin/orders/:id  ← n'existe pas
  // APRÈS : GET /api/orders/admin/:id  ← route réelle
  getAdminOrderById: (orderId) => api.get(`/api/orders/admin/${orderId}`),

  // ✅ FIX M-14 : route réelle dans adminRoutes.js
  // AVANT : PUT /api/admin/orders/:id  ← n'existe pas
  // APRÈS : PUT /api/admin/orders/:id/status ← route réelle
  updateOrderStatus: (orderId, status, extra = {}) =>
    api.put(`/api/admin/orders/${orderId}/status`, { status, ...extra }),

  // Mise à jour complète (statut + livraison + notes) via orderRoutes
  updateOrder: (orderId, data) => api.put(`/api/orders/admin/${orderId}`, data),

};

// ─── UTILITAIRES ──────────────────────────────────────────────────────────────

export const formatOrderFields = (order) => {
  const metadata = order?.userSubmittedDataMetadata || order?.fieldsMetadata || [];
  const values   = order?.userSubmittedData || order?.fields || {};
  if (!metadata.length) return [];
  return metadata.map(meta => ({
    label: meta.label,
    value: values?.[meta.name] || '',
    type:  meta.type,
  }));
};

export const formatOrderStatus = (status) => {
  const map = {
    'En cours':   { label: '🔄 En cours',   color: 'text-yellow-700', bgColor: 'bg-yellow-100', borderColor: 'border-yellow-300' },
    'Terminé':    { label: '✅ Terminé',     color: 'text-green-700',  bgColor: 'bg-green-100',  borderColor: 'border-green-300' },
    'Annulé':     { label: '❌ Annulé',      color: 'text-red-700',    bgColor: 'bg-red-100',    borderColor: 'border-red-300' },
    'Remboursé':  { label: '💰 Remboursé',   color: 'text-purple-700', bgColor: 'bg-purple-100', borderColor: 'border-purple-300' },
  };
  return map[status] || { label: status || '—', color: 'text-gray-700', bgColor: 'bg-gray-100', borderColor: 'border-gray-300' };
};

// Une commande confirmée ne peut plus être annulée par le client


export default orderService;
