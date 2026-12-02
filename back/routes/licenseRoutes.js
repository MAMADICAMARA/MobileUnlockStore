// back/routes/licenseRoutes.js
const express = require('express');
const router = express.Router();
const { getMyLicenses, getMyResults } = require('../controllers/licenseController');
const { protect } = require('../middleware/authMiddleware');

// @route   GET /api/licenses/my-licenses
// @desc    Lister les licences de l'utilisateur
router.get('/my-licenses', protect, getMyLicenses);

// @route   GET /api/licenses/my-results
// @desc    Licences + commandes avec données de retour (liste unifiée)
router.get('/my-results', protect, getMyResults);

module.exports = router;
