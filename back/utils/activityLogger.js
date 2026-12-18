'use strict';
const ActivityLog = require('../models/ActivityLog');

/**
 * Journal d'activité. L'adresse est celle que le serveur constate (req.ip, réglée par « trust proxy »
 * dans app.js), jamais l'en-tête X-Forwarded-For que n'importe qui peut écrire.
 */
const logActivity = async ({ userId, userEmail, userName = '', action, category, details = {}, req, status = 'success' }) => {
  try {
    await ActivityLog.create({
      userId, userEmail, userName, action, category, details, status,
      ip: req?.ip || '',
      userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 300),
    });
  } catch (err) {
    console.error('[ACTIVITY] Log error:', err.message);
  }
};

/** Décision prise par un admin (recharge, remboursement, rôle…). */
const logAdmin = (req, action, details) => logActivity({
  userId: req.user._id, userEmail: req.user.email, userName: req.user.name, action, category: 'admin', details, req,
});

module.exports = { logActivity, logAdmin };
