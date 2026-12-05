// back/routes/providerRoutes.js
// Gestion des fournisseurs API — toutes les routes sont protégées admin.
// Le webhook/callback public vit dans providerFeedbackRoutes.js.
const express = require('express');
const router  = express.Router();
const { protect, admin } = require('../middleware/authMiddleware');
const pc = require('../controllers/providerController');

// ─── Utilitaire : validation de l'ObjectId ────────────────────────────────
router.param('id', pc.validateIdParam);

// ─── Catalogue public (sans auth) ─────────────────────────────────────────
router.get('/catalog/public', pc.getPublishedCatalog);

// ─── Types d'intégration ───────────────────────────────────────────────────
router.get('/provider-integration-types', protect, admin, pc.getIntegrationTypes);

// ─── Fournisseurs ────────────────────────────────────────────────────────
router.get('/providers',                  protect, admin, pc.getAllProviders);
router.post('/providers',                 protect, admin, pc.createProvider);
router.get('/providers/:id',              protect, admin, pc.getProviderById);
router.put('/providers/:id',              protect, admin, pc.updateProvider);
router.delete('/providers/:id',           protect, admin, pc.deleteProvider);
router.post('/providers/:id/test',        protect, admin, pc.testProviderConnection);
router.post('/providers/:id/catalog',                protect, admin, pc.syncProviderCatalog);
router.get('/providers/:id/catalog',                 protect, admin, pc.getProviderCatalog);
router.patch('/providers/:id/catalog/:itemId',       protect, admin, pc.updateCatalogItem);
router.get('/providers/:id/catalog-groups',                        protect, admin, pc.getCatalogGroups);
router.post('/providers/:id/catalog-groups',                       protect, admin, pc.createCatalogGroup);
router.put('/providers/:id/catalog-groups/:groupName',             protect, admin, pc.updateCatalogGroup);
router.post('/providers/:id/catalog/bulk-group',                   protect, admin, pc.bulkAssignGroup);
router.put('/providers/:id/automation',              protect, admin, pc.setProviderAutomation);

// ─── Associations service ↔ fournisseur ────────────────────────────────────
router.get('/provider-services',          protect, admin, pc.getAllProviderServices);
router.post('/provider-services',         protect, admin, pc.createProviderService);
router.put('/provider-services/:id',      protect, admin, pc.updateProviderService);
router.delete('/provider-services/:id',   protect, admin, pc.deleteProviderService);

// ─── Commandes fournisseur ─────────────────────────────────────────────────
router.get('/provider-orders',                      protect, admin, pc.getProviderOrders);
router.get('/provider-orders/:id/timeline',         protect, admin, pc.getProviderOrderTimeline);
router.post('/provider-orders/:id/check',           protect, admin, pc.checkProviderOrder);
router.post('/provider-orders/:id/reconcile',       protect, admin, pc.reconcileProviderOrder);
router.post('/provider-orders/:id/resolve',         protect, admin, pc.resolveProviderOrder);
router.post('/provider-orders/:id/retry',           protect, admin, pc.retryProviderOrder);
router.post('/provider-orders/:id/refund',          protect, admin, pc.refundProviderOrder);

module.exports = router;
