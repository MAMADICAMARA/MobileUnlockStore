'use strict';
// Vérification d'un paiement chez le service de paiement : à la demande (page de retour du client) et
// en tâche de fond, pour les confirmations qui ne sont jamais arrivées.
// La tâche ne relit que les paiements créés avec « autoCheck » : l'historique antérieur n'est pas rejoué.

const PaymentProvider = require('../../models/PaymentProvider');
const PaymentTransaction = require('../../models/PaymentTransaction');
const PaymentSettings = require('../../models/PaymentSettings');
const { decryptApiKeys, confirmAndCredit } = require('../../utils/paymentHelpers');
const { getPaymentService } = require('./index');

const MINUTE = 60_000;
const GIVE_UP_AFTER_MS = 72 * 60 * MINUTE;
const WAITS = [2, 5, 10, 20, 40, 60]; // minutes entre deux vérifications ; la dernière valeur se répète

const firstCheckAt = () => new Date(Date.now() + WAITS[0] * MINUTE);

/** Demande l'état réel au service, puis crédite ou note l'échec. Lève si le service ne répond pas. */
async function checkNow(transaction) {
  const provider = await PaymentProvider.findById(transaction.providerId);
  if (!provider) return 'not_found';
  const { status, confirmedAmount, raw } = await getPaymentService(provider.slug)
    .checkStatus({ transaction, provider, apiKeys: decryptApiKeys(provider) });
  return confirmAndCredit({
    internalRef: transaction.internalRef, providerStatus: status, confirmedAmount: confirmedAmount ?? null,
    providerId: provider._id, rawResponse: { source: 'status-check', ...(raw && typeof raw === 'object' ? { response: raw } : {}) },
  });
}

/** Une passe de rattrapage. @returns {Promise<number>} paiements relus */
async function runPaymentCatchUp({ now = new Date(), limit = 20 } = {}) {
  const settings = await PaymentSettings.findOne({ key: 'global' }).lean();
  if (!settings?.automaticPaymentEnabled) return 0;

  let checked = 0;
  while (checked < limit) {
    // Réservé en avançant la prochaine date : deux serveurs ne relisent pas le même paiement.
    const due = await PaymentTransaction.findOne({ autoCheck: true, credited: false, nextCheckAt: { $lte: now } }).sort({ nextCheckAt: 1 }).lean();
    if (!due) break;
    const tries = (due.checkCount || 0) + 1;
    const wait = WAITS[Math.min(tries, WAITS.length - 1)] * MINUTE;
    const { modifiedCount } = await PaymentTransaction.updateOne(
      { _id: due._id, nextCheckAt: due.nextCheckAt },
      { $set: { nextCheckAt: new Date(now.getTime() + wait), checkCount: tries } },
    );
    checked++;
    if (!modifiedCount) continue;

    let answered = false;
    try {
      await checkNow(due);
      answered = true;
    } catch (err) {
      console.warn(`[PAIEMENT] ${due.internalRef} : le service ne répond pas (${err.message})`);
    }
    // Trois jours sans paiement, réponse à l'appui : la facture est close. Une confirmation tardive reste acceptée.
    if (answered && now - due.createdAt > GIVE_UP_AFTER_MS) {
      await PaymentTransaction.updateOne({ _id: due._id, credited: false, status: 'pending' }, { $set: { status: 'cancelled' } });
      await PaymentTransaction.updateOne({ _id: due._id }, { $set: { autoCheck: false } });
    }
  }
  return checked;
}

let timer = null;
function startPaymentCatchUp({ intervalMs = MINUTE } = {}) {
  if (timer) return;
  const tick = async () => {
    try { await runPaymentCatchUp(); } catch (err) { console.error('[PAIEMENT] Rattrapage :', err.message); }
    if (timer) timer = setTimeout(tick, intervalMs);
  };
  timer = setTimeout(tick, intervalMs);
}

function stopPaymentCatchUp() {
  clearTimeout(timer);
  timer = null;
}

module.exports = { checkNow, firstCheckAt, runPaymentCatchUp, startPaymentCatchUp, stopPaymentCatchUp };
