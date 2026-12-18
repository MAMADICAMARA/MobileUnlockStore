// back/services/payment/paydunya.js
// Intégration PayDunya — Checkout Invoice API.
// Sources vérifiées : endpoints sandbox/prod et en-têtes PAYDUNYA-*-KEY confirmés
// via developers.paydunya.com/doc/EN/dmp et le SDK officiel paydunya-node-master.
// ⚠️ Le format exact de la sérialisation de la réponse "data" en IPN (voir
// verifyWebhook) et le chemin précis de l'URL de checkout doivent être
// reconfirmés lors des premiers tests en sandbox — la documentation officielle
// bloque l'accès automatisé (403), ces valeurs viennent de sources secondaires.
const axios  = require('axios');
const crypto = require('crypto');

const BASE_URL = {
  sandbox:    'https://app.paydunya.com/sandbox-api/v1',
  production: 'https://app.paydunya.com/api/v1',
};

const buildHeaders = (apiKeys) => ({
  'Content-Type':        'application/json',
  'PAYDUNYA-MASTER-KEY':  apiKeys.key1, // Master Key
  'PAYDUNYA-PUBLIC-KEY':  apiKeys.key2, // Public Key
  'PAYDUNYA-PRIVATE-KEY': apiKeys.key3, // Private Key
  'PAYDUNYA-TOKEN':       apiKeys.key4, // Token
});

// ─── Initier un paiement ────────────────────────────────────────────────────
const initiate = async ({ transaction, provider, apiKeys }) => {
  const baseUrl = BASE_URL[provider.environment];
  const body = {
    invoice: {
      total_amount: transaction.amountInProviderCurrency || transaction.amountCharged,
      description: `Recharge solde MobileUnlockStore — ${transaction.internalRef}`,
    },
    store: { name: 'MobileUnlockStore' },
    actions: {
      cancel_url:   provider.config.cancelUrl,
      return_url:   provider.config.returnUrl,
      callback_url: provider.config.extraParams?.webhookUrl,
    },
    custom_data: { internalRef: transaction.internalRef },
  };

  const { data } = await axios.post(`${baseUrl}/checkout-invoice/create`, body, {
    headers: buildHeaders(apiKeys),
    timeout: 30000,
  });

  if (data.response_code !== '00') {
    throw new Error(data.response_text || 'Erreur PayDunya lors de la création de la facture.');
  }

  return {
    paymentUrl:      data.response_text?.startsWith('http') ? data.response_text : `https://paydunya.com/checkout/invoice/${data.token}`,
    providerRef:     data.token,
    providerOrderId: data.token,
    raw:             data,
  };
};

// ─── Vérifier le statut d'une facture (polling / fallback) ─────────────────
const checkStatus = async ({ transaction, provider, apiKeys }) => {
  const baseUrl = BASE_URL[provider.environment];
  const { data } = await axios.get(`${baseUrl}/checkout-invoice/confirm/${transaction.providerOrderId}`, {
    headers: buildHeaders(apiKeys),
    timeout: 15000,
  });
  const status = data.status === 'completed' ? 'completed' : data.status === 'cancelled' ? 'failed' : 'pending';
  return { status, confirmedAmount: data?.invoice?.total_amount ?? data?.total_amount ?? null, raw: data };
};

// ─── Vérifier un webhook IPN entrant ────────────────────────────────────────
// F02 fix : on ne se fie plus au hash sha512(masterKey) — valeur fixe qui ne
// signe pas le contenu. On re-vérifie le statut auprès de l'API PayDunya.
const verifyWebhook = async ({ body, apiKeys, provider }) => {
  let payload = body?.data;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  if (!payload) return { valid: false };

  const internalRef   = payload.custom_data?.internalRef;
  const providerOrderId = payload.invoice?.token || payload.token;
  if (typeof internalRef !== 'string' || !/^[\w-]{1,100}$/.test(String(providerOrderId || ''))) return { valid: false };

  // Re-vérification du statut auprès de l'API PayDunya (source de vérité)
  const baseUrl = BASE_URL[provider?.environment || 'sandbox'];
  const { data } = await axios.get(
    `${baseUrl}/checkout-invoice/confirm/${providerOrderId}`,
    { headers: buildHeaders(apiKeys), timeout: 15000 }
  );
  const status = data.status === 'completed' ? 'completed'
    : data.status === 'cancelled' ? 'failed' : 'pending';

  // F15 : extraire le montant confirmé par l'API pour vérification côté confirmAndCredit
  const confirmedAmount = data?.invoice?.total_amount ?? data?.total_amount ?? null;

  // Stocker la réponse API vérifiée, pas le payload IPN brut (ne contient pas le hash)
  // Audit H-01 : on renvoie l'identifiant de facture réellement confirmé afin que
  // confirmAndCredit vérifie qu'il correspond bien à la transaction ciblée.
  return { valid: true, internalRef, status, raw: data, confirmedAmount, confirmedProviderRef: providerOrderId };
};

/** Lecture seule : cherche une facture inexistante ; seule une réponse sur les clés est un échec. */
const testConnection = async ({ provider, apiKeys }) => {
  const { data } = await axios.get(`${BASE_URL[provider.environment]}/checkout-invoice/confirm/test-connexion`, {
    headers: buildHeaders(apiKeys), timeout: 15000, validateStatus: (s) => s < 500,
  });
  const text = String(data?.response_text || data?.description || '');
  return { ok: Boolean(data?.response_code) && !/key|clé|token|unauthori|disabled|mode/i.test(text), message: text };
};

module.exports = { initiate, checkStatus, verifyWebhook, testConnection };
