'use strict';
// Confirmation d'une action sensible (paramètres financiers, taux, seuils de sécurité) par le code de l'application
// d'authentification (TOTP). Garde-fous :
//  - double authentification obligatoire sur le compte ;
//  - même compteur d'échecs, même blocage et mêmes seuils que la connexion (seuils en base, relus à chaque
//    demande : services/accountSecurity.js ; absents → refus) : chaque code faux
//    compte, un compte bloqué ne confirme plus rien, et les admins sont prévenus du blocage ;
//  - un code ne sert qu'une fois (RFC 6238 §5.2) : le pas de temps accepté est enregistré, tout code d'un
//    pas égal ou antérieur est refusé, y compris deux envois simultanés du même code (écriture conditionnelle).
// À appeler APRÈS les contrôles métier de la demande : un refus métier ne doit ni consommer ni compter le code.

const otplib = require('otplib'); // appelé via le module : remplaçable dans les tests
const User = require('../models/User');
const { notifyAllAdmins } = require('./notifications');
const { requireAccountSecurity } = require('../services/accountSecurity');

const FIELDS = '+twoFactorSecret twoFactorEnabled +failedLoginAttempts +lockUntil +lastTotpStep email';

const notLocked = (now) => ({ $or: [{ lockUntil: null }, { lockUntil: { $lte: now } }] });
const refusal = (status, code, message) => ({ status, code, message });

/** Code à 6 chiffres saisi, ou null. */
function readCode(value) {
  const code = typeof value === 'number' ? String(value) : value;
  return typeof code === 'string' && /^\d{6}$/.test(code.trim()) ? code.trim() : null;
}

/** Pas de temps (RFC 6238) du code s'il est juste, sinon null. Ne lève jamais : un incident vaut un refus. */
async function matchedStep(code, secret, toleranceSeconds) {
  const token = readCode(code);
  if (!token || !secret) return null;
  try {
    const result = await otplib.verify({ token, secret, epochTolerance: toleranceSeconds });
    return result && result.valid === true && Number.isSafeInteger(result.timeStep) ? result.timeStep : null;
  } catch {
    return null;
  }
}

/** Code faux : compté ; au dernier essai, blocage et alerte (une seule, même sur des essais simultanés). */
async function countFailure(user, action, policy) {
  const { maxFailedAttempts, lockMinutes, lockMs } = policy;
  const counted = await User.findByIdAndUpdate(user._id, { $inc: { failedLoginAttempts: 1 } }, { returnDocument: 'after' })
    .select('+failedLoginAttempts').lean();
  const attempts = counted?.failedLoginAttempts ?? maxFailedAttempts;
  if (attempts < maxFailedAttempts) {
    return refusal(403, 'TWO_FACTOR_INVALID', `Code de double authentification invalide ou expiré. ${maxFailedAttempts - attempts} tentative(s) restante(s).`);
  }
  const now = new Date();
  const locked = await User.updateOne(
    { _id: user._id, ...notLocked(now) },
    { $set: { lockUntil: new Date(now.getTime() + lockMs), emailOtpCode: null, emailOtpExpires: null } },
  );
  if (locked.modifiedCount) {
    await notifyAllAdmins({
      title: '🔒 Compte admin bloqué : codes de double authentification incorrects',
      message: `${maxFailedAttempts} codes incorrects pour « ${action} » sur le compte ${user.email || user._id}. `
        + `Connexion et confirmations bloquées ${lockMinutes} minute(s). Si ce n'est pas vous, changez le mot de passe de ce compte.`,
      type: 'error',
    });
  }
  return refusal(423, 'ACCOUNT_LOCKED', `Trop de codes incorrects : compte bloqué ${lockMinutes} minute(s).`);
}

/**
 * Vérifie et CONSOMME le code d'une action sensible.
 * @param {*} userId compte connecté
 * @param {*} code code saisi
 * @param {{action?:string}} [context] libellé de l'action (alerte de blocage)
 * @returns {Promise<null|{status:number, code:string, message:string}>} null : code accepté
 */
async function refuseSensitiveCode(userId, code, { action = 'action sensible' } = {}) {
  let policy;
  try {
    policy = await requireAccountSecurity();
  } catch (err) {
    if (err.name !== 'SecurityRefused') throw err;
    console.error(`❌ Confirmation « ${action} » refusée : ${err.message}`);
    return refusal(err.httpStatus, err.code, err.message);
  }
  const user = await User.findById(userId).select(FIELDS).lean();
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    return refusal(403, 'TWO_FACTOR_REQUIRED', 'Activez la double authentification sur votre compte : elle est obligatoire pour cette action.');
  }
  const now = new Date();
  if (user.lockUntil && new Date(user.lockUntil) > now) {
    const minutes = Math.max(1, Math.ceil((new Date(user.lockUntil) - now) / 60_000));
    return refusal(423, 'ACCOUNT_LOCKED', `Trop de codes incorrects : compte bloqué encore ${minutes} minute(s).`);
  }
  if (user.lockUntil) {
    // Blocage terminé : un nouveau jeu d'essais complet, comme à la connexion.
    await User.updateOne({ _id: user._id, lockUntil: { $lte: now } }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
  }

  const step = await matchedStep(code, user.twoFactorSecret, policy.totpToleranceSeconds);
  if (step === null) return countFailure(user, action, policy);

  const used = await User.updateOne(
    { _id: user._id, $and: [notLocked(new Date()), { $or: [{ lastTotpStep: null }, { lastTotpStep: { $lt: step } }] }] },
    { $set: { lastTotpStep: step, failedLoginAttempts: 0 } },
  );
  if (!used.matchedCount) {
    const latest = await User.findById(user._id).select('+lockUntil').lean();
    if (latest && latest.lockUntil && new Date(latest.lockUntil) > new Date()) {
      return refusal(423, 'ACCOUNT_LOCKED', `Trop de codes incorrects : compte bloqué ${policy.lockMinutes} minute(s).`);
    }
    return refusal(403, 'TWO_FACTOR_REPLAY', 'Ce code a déjà servi. Attendez le code suivant de votre application, puis réessayez.');
  }
  return null;
}

module.exports = { refuseSensitiveCode, readCode };
