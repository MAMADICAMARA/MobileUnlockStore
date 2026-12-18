'use strict';
// Porte-monnaie : le SEUL fichier du projet autorisé à modifier User.balance
// (règle vérifiée par tests/regression/regles.test.js).
//
// Déroulé d'un mouvement, sans transaction MongoDB (la base locale n'en a pas) :
//   1. la ligne du journal est écrite d'abord, « pending », avec une clé unique ;
//   2. le solde change et la clé est retenue sur le compte, dans UNE seule écriture atomique ;
//   3. la ligne du journal passe à « applied ».
// Où que le serveur s'arrête, rejouer la même clé termine le mouvement sans jamais le doubler :
// avant 2 rien n'a bougé ; après 2 la clé est déjà sur le compte, donc l'étape 2 est refusée.

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const BalanceMovement = require('../models/BalanceMovement');

const KEYS_PER_USER = 100; // clés retenues par compte ; une ligne « pending » est reprise en 2 minutes
const HALF_CENT = 0.004;   // tolère le bruit des nombres flottants des anciens soldes

const WALLET_ERROR = Object.freeze({
  INVALID: 'INVALID',
  KEY_REUSED: 'KEY_REUSED',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
});

class WalletError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WalletError';
    this.code = code;
  }
}

const roundMoney = (n) => {
  const r = Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  return r === 0 ? 0 : r; // évite -0
};

// L'index unique du journal est construit au démarrage ; on l'attend avant le premier mouvement.
let indexReady = null;
const ensureIndex = () => {
  if (!indexReady) {
    indexReady = BalanceMovement.init().catch((err) => {
      indexReady = null;
      console.error('[WALLET] Index du journal non vérifié :', err.message);
    });
  }
  return indexReady;
};

/**
 * Mouvement de solde, appliqué une seule fois par clé.
 * @param {{key:string, userId:*, amount:number, type:string, orderId?:*, adminId?:*, paymentRef?:string, note?:string}} input
 *   amount : positif pour créditer, négatif pour débiter.
 * @returns {Promise<{applied:boolean, duplicate:boolean, balance:number, movement:Object}>}
 *   duplicate = true : cette opération avait déjà été faite, le solde n'a pas bougé.
 * @throws {WalletError}
 */
async function move({ key, userId, amount, type, orderId, adminId, paymentRef, note }) {
  const value = roundMoney(amount);
  if (typeof key !== 'string' || !key || key.length > 200) throw new WalletError(WALLET_ERROR.INVALID, 'Clé de mouvement invalide.');
  if (!Number.isFinite(value) || value === 0) throw new WalletError(WALLET_ERROR.INVALID, 'Montant de mouvement invalide.');
  if (!mongoose.isValidObjectId(userId)) throw new WalletError(WALLET_ERROR.INVALID, 'Compte invalide.');

  await ensureIndex();

  const line = {
    userId, type, amount: value, state: 'pending', idempotencyKey: key,
    ...(orderId ? { orderId } : {}),
    ...(adminId ? { adminId } : {}),
    ...(paymentRef ? { paymentRef } : {}),
    ...(note ? { note: String(note).slice(0, 500) } : {}),
  };

  let movement;
  try {
    movement = (await BalanceMovement.create(line)).toObject();
  } catch (err) {
    if (err.code !== 11000) throw err;
    movement = await BalanceMovement.findOne({ idempotencyKey: key }).lean();
    // La ligne vient d'être retirée par un essai concurrent refusé (solde insuffisant) : on reprend avec la nôtre.
    if (!movement) movement = { _id: new mongoose.Types.ObjectId(), ...line };
  }

  if (String(movement.userId) !== String(userId) || movement.amount !== value) {
    throw new WalletError(WALLET_ERROR.KEY_REUSED, 'Cette opération a déjà été enregistrée avec d\'autres informations.');
  }
  if (movement.state !== 'pending') {
    return { applied: false, duplicate: true, balance: await balanceOf(userId), movement };
  }
  return settle(movement);
}

/** Étapes 2 et 3 : applique une ligne « pending ». */
async function settle(movement) {
  const { idempotencyKey: key, amount } = movement;
  const userId = new mongoose.Types.ObjectId(String(movement.userId));

  // Pipeline exécuté par MongoDB : lecture, calcul et écriture du solde sont indivisibles.
  const user = await User.collection.findOneAndUpdate(
    {
      _id: userId,
      walletKeys: { $ne: key },
      ...(amount < 0 ? { balance: { $gte: -amount - HALF_CENT } } : {}),
    },
    [{
      $set: {
        balance: { $round: [{ $add: [{ $ifNull: ['$balance', 0] }, amount] }, 2] },
        walletKeys: { $slice: [{ $concatArrays: [{ $ifNull: ['$walletKeys', []] }, [{ $literal: key }]] }, -KEYS_PER_USER] },
        updatedAt: '$$NOW',
      },
    }],
    { returnDocument: 'after', projection: { balance: 1 } },
  );

  if (user) {
    const balance = roundMoney(user.balance);
    const applied = await finalize(movement, { balanceBefore: roundMoney(balance - amount), balanceAfter: balance });
    return { applied: true, duplicate: false, balance, movement: applied };
  }

  const account = await User.findById(userId).select('balance +walletKeys').lean();
  if (account && (account.walletKeys || []).includes(key)) {
    // Déjà appliqué par un appel simultané, ou avant un arrêt du serveur : il ne reste qu'à clore la ligne.
    const applied = await finalize(movement, {});
    return { applied: false, duplicate: true, balance: roundMoney(account.balance || 0), movement: applied };
  }

  await BalanceMovement.deleteOne({ idempotencyKey: key, state: 'pending' });
  if (!account) throw new WalletError(WALLET_ERROR.USER_NOT_FOUND, 'Compte client introuvable.');
  throw new WalletError(WALLET_ERROR.INSUFFICIENT_FUNDS, 'Solde insuffisant');
}

async function finalize(movement, amounts) {
  const { _id, createdAt, updatedAt, __v, state, balanceBefore, balanceAfter, ...line } = movement;
  try {
    return await BalanceMovement.findOneAndUpdate(
      { idempotencyKey: movement.idempotencyKey },
      { $set: { ...line, ...amounts, state: 'applied', appliedAt: new Date() } },
      { returnDocument: 'after', upsert: true },
    ).lean();
  } catch (err) {
    // Le solde est juste ; la ligne reste « pending » et sera close par walletRecovery.
    console.error(`[WALLET] Journal à clore (${movement.idempotencyKey}) :`, err.message);
    return movement;
  }
}

async function balanceOf(userId) {
  const user = await User.findById(userId).select('balance').lean();
  return roundMoney((user && user.balance) || 0);
}

/**
 * Termine les mouvements interrompus par un arrêt du serveur.
 * Un crédit est toujours versé. Un débit jamais parti est abandonné : on ne facture pas après coup.
 */
async function resumePending({ olderThanMs = 2 * 60_000, limit = 100 } = {}) {
  const lines = await BalanceMovement.find({ state: 'pending', createdAt: { $lt: new Date(Date.now() - olderThanMs) } })
    .sort({ createdAt: 1 }).limit(limit).lean();
  let done = 0;
  for (const line of lines) {
    try {
      if (line.amount < 0) {
        const applied = await User.exists({ _id: line.userId, walletKeys: line.idempotencyKey });
        if (applied) await finalize(line, {});
        else await BalanceMovement.deleteOne({ _id: line._id, state: 'pending' });
      } else {
        await settle(line);
      }
      done++;
    } catch (err) {
      console.error(`[WALLET] Reprise impossible (${line.idempotencyKey}) :`, err.message);
    }
  }
  return done;
}

const newKey = (prefix) => `${prefix}:${crypto.randomUUID()}`;

module.exports = { move, resumePending, balanceOf, roundMoney, newKey, WalletError, WALLET_ERROR };
