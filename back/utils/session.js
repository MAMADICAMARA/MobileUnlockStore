'use strict';
// Jetons de connexion : un seul endroit les signe et les lit.
// Chaque jeton porte la « version » de session du compte : changer de mot de passe
// l'augmente, et tous les jetons émis avant cessent aussitôt d'être acceptés.

const jwt = require('jsonwebtoken');

const ALGORITHM = 'HS256';
const LIFETIME = '24h';

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
  return process.env.JWT_SECRET;
};

/** @param {Object} user compte lu avec `+sessionVersion` (absent = jamais changé) */
const signSession = (user) => jwt.sign(
  { id: String(user._id), _id: String(user._id), role: user.role, v: user.sessionVersion || 0 },
  secret(),
  { expiresIn: LIFETIME, algorithm: ALGORITHM },
);

const bearer = (req) => /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1] || null;

/** Contenu du jeton s'il est authentique et non expiré, sinon null. Ne consulte pas la base. */
function readSession(req) {
  const token = bearer(req);
  if (!token) return null;
  try {
    const session = jwt.verify(token, secret(), { algorithms: [ALGORITHM] });
    return /^[0-9a-f]{24}$/i.test(session.id) ? session : null;
  } catch {
    return null;
  }
}

/** Le jeton date-t-il d'avant le dernier changement de mot de passe ? */
const isRevoked = (session, user) => (session.v || 0) !== (user.sessionVersion || 0);

module.exports = { signSession, readSession, isRevoked, bearer };
