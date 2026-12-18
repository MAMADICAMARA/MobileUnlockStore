'use strict';
// Filet de sécurité de l'argent : termine, toutes les minutes, ce qu'un arrêt du serveur a interrompu.
// Ne touche qu'aux opérations lancées par le porte-monnaie (lignes « pending », commandes refundPending) :
// l'historique antérieur n'est jamais rejoué.

const Order = require('../models/Order');
const BalanceMovement = require('../models/BalanceMovement');
const wallet = require('./wallet');
const { resumeRefunds } = require('./refunds');
const { notifyAllAdmins } = require('../utils/notifications');

const INTERVAL_MS = 60_000;
const ORPHAN_AFTER_MS = 10 * 60_000;

/** Client débité, mais commande jamais enregistrée (arrêt entre les deux) : il est recrédité. */
async function restoreOrphanPurchases({ olderThanMs = ORPHAN_AFTER_MS, limit = 100 } = {}) {
  const purchases = await BalanceMovement.find({
    type: 'purchase', state: 'applied', checkedAt: null, createdAt: { $lt: new Date(Date.now() - olderThanMs) },
  }).sort({ createdAt: 1 }).limit(limit).lean();

  let restored = 0;
  for (const purchase of purchases) {
    try {
      if (!(await Order.exists({ _id: purchase.orderId }))) {
        const { applied } = await voidPurchase(purchase);
        if (applied) {
          restored++;
          await notifyAllAdmins({
            title: 'Achat rétabli',
            message: `Un client avait été débité de ${-purchase.amount} FG sans que sa commande soit enregistrée. Son solde a été rétabli.`,
            type: 'warning',
          });
        }
      }
      await BalanceMovement.updateOne({ _id: purchase._id }, { $set: { checkedAt: new Date() } });
    } catch (err) {
      console.error(`[WALLET] Achat ${purchase.orderId} à vérifier :`, err.message);
    }
  }
  return restored;
}

/** Rend le montant d'un achat dont la commande n'existe pas. Une seule fois par achat. */
function voidPurchase(purchase) {
  return wallet.move({
    key: `order-void:${purchase.orderId}`,
    userId: purchase.userId,
    amount: -purchase.amount,
    type: 'purchase_void',
    orderId: purchase.orderId,
    note: 'Commande non enregistrée',
  });
}

async function runWalletRecovery(options = {}) {
  const movements = await wallet.resumePending(options);
  const refunds = await resumeRefunds(options);
  const purchases = await restoreOrphanPurchases(options);
  return { movements, refunds, purchases };
}

let timer = null;
function startWalletRecovery({ intervalMs = INTERVAL_MS } = {}) {
  if (timer) return;
  const tick = async () => {
    try { await runWalletRecovery(); } catch (err) { console.error('[WALLET] Reprise :', err.message); }
    if (timer) timer = setTimeout(tick, intervalMs);
  };
  timer = setTimeout(tick, intervalMs);
}

function stopWalletRecovery() {
  clearTimeout(timer);
  timer = null;
}

module.exports = { runWalletRecovery, startWalletRecovery, stopWalletRecovery, voidPurchase };
