// back/routes/paymentRoutes.js
const express = require('express');
const router = express.Router();
const { requireIds } = require('../utils/input');

requireIds(router, 'id');
const {
  getAllProviders, getSettings, initiatePayment, verifyPaymentStatus, getMyTransactions,
} = require('../controllers/paymentController');
const {
  getProviderById, updateProvider, toggleProvider, testProviderConnection,
  updateSettings, getAllTransactions, getTransactionById, closeReview,
} = require('../controllers/paymentProviderController');
const { handleWebhook } = require('../controllers/paymentWebhookController');
const { protect, admin } = require('../middleware/authMiddleware');

// ─── Paramètres généraux (interrupteur global + frais) ─────────────────────
router.get('/settings', getSettings); // public — le client doit savoir si l'auto-paiement est actif
router.put('/settings', protect, admin, updateSettings);

// ─── Providers de paiement ──────────────────────────────────────────────────
router.get('/providers',            protect, getAllProviders); // client : actifs seulement / admin : tous
router.get('/providers/:id',        protect, admin, getProviderById);
router.put('/providers/:id',        protect, admin, updateProvider);
router.patch('/providers/:id/toggle', protect, admin, toggleProvider);
router.post('/providers/:id/test',  protect, admin, testProviderConnection);

// ─── Paiement client ────────────────────────────────────────────────────────
router.post('/initiate',                  protect, initiatePayment);
router.get('/status/:transactionId',      protect, verifyPaymentStatus);
router.get('/my-transactions',            protect, getMyTransactions);

// ─── Historique admin ───────────────────────────────────────────────────────
router.get('/transactions',      protect, admin, getAllTransactions);
router.get('/transactions/:id',  protect, admin, getTransactionById);
router.patch('/transactions/:id/review', protect, admin, closeReview);

// ─── Webhooks — PUBLIC, sécurisé par signature propre à chaque provider ────
router.post('/webhook/:providerSlug', handleWebhook);

module.exports = router;
