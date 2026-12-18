'use strict';
// Qui est connecté, et avec quels droits.
// 401 = jeton absent ou refusé (le site déconnecte) ; une panne de la base donne 503, jamais 401.

const User = require('../models/User');
const SystemSettings = require('../models/SystemSettings');
const { readSession, isRevoked, bearer } = require('../utils/session');

const refuse = (res, status, message, code) => res.status(status).json({ success: false, status: 'error', message, ...(code ? { code } : {}) });

const protect = async (req, res, next) => {
  if (!bearer(req)) return refuse(res, 401, 'Non autorisé, pas de token fourni. Veuillez vous connecter.');
  const session = readSession(req);
  if (!session) return refuse(res, 401, 'Token invalide ou expiré. Veuillez vous reconnecter.');

  let user;
  let settings = null;
  try {
    user = await User.findById(session.id).select('-password +sessionVersion').lean();
    if (user && user.role !== 'admin' && !user.isMaintenanceAllowed) settings = await SystemSettings.getSettings();
  } catch (err) {
    console.error('❌ Vérification du compte impossible :', err.message);
    return refuse(res, 503, 'Service momentanément indisponible. Réessayez dans un instant.');
  }

  if (!user) return refuse(res, 401, 'Utilisateur non trouvé.');
  if (isRevoked(session, user)) return refuse(res, 401, 'Votre mot de passe a changé. Veuillez vous reconnecter.');
  if (user.isActive === false) {
    return refuse(res, 403, 'Votre compte a été suspendu par l\'administrateur. Veuillez contacter le support pour plus d\'informations.', 'ACCOUNT_BLOCKED');
  }
  if (settings && settings.maintenanceMode) return refuse(res, 503, settings.maintenanceMessage, 'MAINTENANCE_MODE');

  const { sessionVersion, ...account } = user;
  req.user = { ...account, id: String(user._id), role: String(user.role || '').toLowerCase() };
  return next();
};

const admin = (req, res, next) => {
  if (req.user && req.user.role === 'admin') return next();
  return refuse(res, 403, 'Accès refusé. Seuls les administrateurs peuvent accéder à cette ressource.');
};

module.exports = { protect, admin };
