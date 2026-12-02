'use strict';
// Notifications in-app (cloche NotificationBell), partagées par le moteur fournisseur.
// Une notification ne doit jamais faire échouer une opération métier : les erreurs sont avalées.

const User = require('../models/User');
const Notification = require('../models/Notification');

/** Notifie chaque compte admin (chacun reçoit la notification sur son propre compte). */
async function notifyAllAdmins({ title, message, type = 'info' }) {
  try {
    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(admins.map((admin) =>
      Notification.create({ userId: admin._id, title, message, type }).catch(() => {})));
  } catch (err) {
    console.warn('⚠️ Notification admin non envoyée:', err.message);
  }
}

async function notifyUser({ userId, title, message, type = 'info' }) {
  try {
    await Notification.create({ userId, title, message, type });
  } catch (err) {
    console.warn('⚠️ Notification client non envoyée:', err.message);
  }
}

module.exports = { notifyAllAdmins, notifyUser };
