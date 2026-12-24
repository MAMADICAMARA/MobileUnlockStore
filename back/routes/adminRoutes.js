'use strict';
// Espace admin. Tout ce qui est monté ici exige un compte administrateur.

const express = require('express');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();
router.use(protect, admin);

router.use(require('./admin/users'));
router.use(require('./admin/services'));
router.use(require('./admin/orders'));
router.use(require('./admin/tickets'));
router.use(require('./admin/licenses'));
router.use(require('./admin/stats'));
router.use(require('./admin/finance'));
router.use(require('./admin/recap'));
router.use(require('./admin/security'));
router.use(require('./admin/announcements'));

module.exports = router;
