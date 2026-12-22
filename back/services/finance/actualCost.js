'use strict';
// Contrôle après coup : ce que le fournisseur a réellement facturé, comparé au coût majoré figé sur la commande.
// Converti au taux du jour de la commande (instantané), jamais au taux actuel.
// Ne lève jamais : un incident ici ne doit pas gêner le moteur fournisseur.

const Order = require('../../models/Order');
const { toMicro, normalizeCurrency } = require('./pricing');
const { notifyAllAdmins } = require('../../utils/notifications');
const { formatFG, serviceNameOf } = require('../orderNotices');

const MICRO = 1_000_000n;
const ceilDiv = (a, b) => (a + b - 1n) / b;

/** Montant du fournisseur en GNF (arrondi au GNF supérieur), ou null s'il ne se convertit pas. */
function toGnf(amount, currency, rates) {
  const code = normalizeCurrency(currency);
  const micro = toMicro(amount);
  if (!code || micro === null) return null;
  if (code === 'GNF') return Number(ceilDiv(micro, MICRO));
  const rate = rates && rates[code];
  return Number.isSafeInteger(rate) && rate > 0 ? Number(ceilDiv(micro * BigInt(rate), MICRO)) : null;
}

// Gravité des alertes : une alerte n'est envoyée que si elle est plus grave que la précédente de la commande.
// 'unknown_currency' (coût non convertible) est enregistré sans alerte.
const SEVERITY = Object.freeze({ unknown_currency: 0, over_marked_cost: 1, loss: 2 });
const severityOf = (alert) => (alert ? SEVERITY[alert] ?? 0 : 0);

/** 'loss' : coût réel au-dessus du montant payé ; 'over_marked_cost' : au-dessus du coût majoré (majoration figée sur la commande). */
function alertOf(costGnf, financial) {
  if (costGnf === null) return 'unknown_currency';
  if (costGnf > financial.amountGnf) return 'loss';
  if (costGnf > financial.markedCostTotalGnf) return 'over_marked_cost';
  return null;
}

/**
 * À appeler dès que providerAmount est connu (acceptation, puis livraison). Idempotent, et sûr en concurrence :
 * l'écriture est conditionnelle (contrôle précédent inchangé), donc deux appels simultanés n'envoient
 * qu'une alerte, et seul l'appel qui a réellement écrit peut alerter.
 * @returns {Promise<Object|null>} le contrôle enregistré, ou null s'il n'y a rien à contrôler
 */
async function recordActualCost(orderId) {
  try {
    const order = await Order.findById(orderId).select('financial financialActual providerAmount providerCurrency serviceDetails').lean();
    if (!order || !order.financial || order.providerAmount == null) return null;
    const known = order.financialActual;
    if (known && known.amount === order.providerAmount && known.currency === (order.providerCurrency || null)) return known;

    const costGnf = toGnf(order.providerAmount, order.providerCurrency, order.financial.rates);
    const actual = {
      amount: order.providerAmount, currency: order.providerCurrency || null, costGnf,
      alert: alertOf(costGnf, order.financial), recordedAt: new Date(),
    };
    const written = await Order.updateOne(
      { _id: orderId, 'financialActual.recordedAt': known && known.recordedAt ? known.recordedAt : null },
      { $set: { financialActual: actual } },
    );
    if (!written.matchedCount) {
      // Un autre appel a enregistré le contrôle entre-temps : c'est lui qui alerte au besoin.
      const latest = await Order.findById(orderId).select('financialActual').lean();
      return (latest && latest.financialActual) || null;
    }

    // Alerte seulement si elle est plus grave que la précédente (jamais pour un retour à la normale ou une baisse).
    const worse = severityOf(actual.alert) > severityOf(known && known.alert) && actual.alert !== 'unknown_currency';
    if (worse) {
      const name = serviceNameOf(order);
      await notifyAllAdmins({
        title: actual.alert === 'loss' ? '🔴 Commande vendue à perte' : '⚠️ Coût fournisseur au-dessus du coût majoré',
        message: `Commande « ${name} » (${orderId}) : le fournisseur a facturé ${formatFG(costGnf)} pour un coût majoré prévu de ${formatFG(order.financial.markedCostTotalGnf)}`
          + ` et un prix payé de ${formatFG(order.financial.amountGnf)}. Vérifiez le prix de ce produit.`,
        type: actual.alert === 'loss' ? 'error' : 'warning',
      });
    }
    return actual;
  } catch (err) {
    console.error('[PRICING] Coût réel non contrôlé :', err.message);
    return null;
  }
}

module.exports = { recordActualCost, toGnf, alertOf, severityOf };
