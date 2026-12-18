'use strict';
const express = require('express');
const auth = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/register', auth.register);
router.post('/verify-email', auth.verifyEmail);
router.post('/login', auth.login);
router.post('/forgot-password', auth.forgotPassword);
router.post('/reset-password', auth.resetPassword);

router.get('/profile', protect, auth.getProfile);
router.put('/profile', protect, auth.updateProfile);
router.put('/change-password', protect, auth.changePassword);

router.post('/2fa/setup', protect, auth.setup2FA);
router.post('/2fa/enable', protect, auth.enable2FA);
router.post('/2fa/disable', protect, auth.disable2FA);

module.exports = router;
