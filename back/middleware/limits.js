'use strict';
// Limites de débit. Une personne connectée a son propre compteur ; sinon c'est son adresse qui compte.
// L'adresse vient de req.ip, réglée par « trust proxy » dans app.js : derrière Cloudflare, un mauvais
// réglage ferait partager un seul compteur à tous les visiteurs.

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { readSession } = require('../utils/session');

const MINUTE = 60 * 1000;

const addressOf = (req) => ipKeyGenerator(req.ip || '');
const accountOrAddress = (req) => {
  const session = readSession(req);
  return session ? `compte:${session.id}` : addressOf(req);
};
const emailOf = (req) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '');

const limiter = ({ minutes, max, message, key = accountOrAddress, skip = () => false }) => rateLimit({
  windowMs: minutes * MINUTE,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: key,
  skip,
  handler: (req, res) => res.status(429).json({ success: false, message }),
});

const perQuarter = (max, message, key) => limiter({ minutes: 15, max, message: `${message} Réessayez dans 15 minutes.`, key });

// Confirmations des fournisseurs : toutes viennent de la même adresse, et chacune est signée ou revérifiée.
const isCallback = (req) => /^\/(payments\/webhook|provider-feedback|webhook)\//.test(req.path);

module.exports = {
  api: limiter({ minutes: 1, max: 300, message: 'Trop de requêtes. Réessayez dans un instant.', skip: isCallback }),
  callbacks: limiter({ minutes: 1, max: 600, message: 'Trop de requêtes.', key: addressOf }),
  catalog: limiter({ minutes: 1, max: 120, message: 'Trop de requêtes sur le catalogue. Réessayez dans un instant.' }),
  register: perQuarter(20, 'Trop de tentatives d\'inscription.', addressOf),
  verifyEmail: perQuarter(30, 'Trop de tentatives de vérification.', addressOf),
  login: [
    perQuarter(100, 'Trop de tentatives de connexion.', addressOf),
    perQuarter(20, 'Trop de tentatives de connexion.', (req) => `${addressOf(req)}|${emailOf(req)}`),
  ],
  forgotPassword: perQuarter(10, 'Trop de demandes.', addressOf),
  resetPassword: perQuarter(20, 'Trop de tentatives.', addressOf),
  changePassword: perQuarter(10, 'Trop de tentatives de changement de mot de passe.'),
  twoFactor: perQuarter(10, 'Trop de tentatives.'),
  contact: perQuarter(5, 'Trop de messages envoyés.', addressOf),
  tickets: perQuarter(30, 'Trop de messages envoyés.'),
  orders: limiter({ minutes: 1, max: 30, message: 'Trop de commandes en peu de temps. Réessayez dans une minute.' }),
  payments: perQuarter(30, 'Trop de demandes de paiement.'),
};
