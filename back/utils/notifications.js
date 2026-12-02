'use strict';
// Utilitaires de notification — source unique de vérité pour notifyAllAdmins / notifyUser.
// Les deux anciens fichiers (paymentHelpers.js, providerService.js) importent depuis ici.

const User         = require('../models/User');
const Notification = require('../models/Notification');

const notifyUser = async ({ userId, title, message, type = 'info' }) => {
  try {
    await Notification.create({ userId, title, message, type });
  } catch (err) {
    console.warn('⚠️ Notification utilisateur non envoyée:', err.message);
  }
};

const notifyAllAdmins = async ({ title, message, type = 'info' }) => {
  try {
    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(admins.map(a =>
      Notification.create({ userId: a._id, title, message, type }).catch(() => {})
    ));
  } catch (err) {
    console.warn('⚠️ Notification admin non envoyée:', err.message);
  }
};

module.exports = { notifyUser, notifyAllAdmins };
