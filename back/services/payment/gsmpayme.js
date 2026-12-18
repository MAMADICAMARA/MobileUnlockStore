// back/services/payment/gsmpayme.js
// Intégration GsmPayme — API de paiement multi-méthodes (USDT, Binance Pay,
// mobile money africain…).
// Docs : docs fournis dans docs/gsmpayme.txt
//
// Clés dans PaymentProvider.apiKeys :
//   key1          = API Key (48 hex chars)
//   webhookSecret = Callback Secret (vérification HMAC-SHA256)
//
// Flux :
//   1. initiate()      → POST /payment_create.php  → retourne pay_url
//   2. verifyWebhook() → vérifie HMAC sur notify_url POST
//   3. checkStatus()   → POST /api.php action=payment_status (polling de secours)

const axios  = require('axios');
const crypto = require('crypto');

const BASE_URL     = 'https://gsmpayme.com';
const CREATE_PATH  = '/payment_create.php';
const STATUS_PATH  = '/api.php';

// ─── Mappage statut GsmPayme → statut interne ────────────────────────────────
const mapStatus = (state) => {
  if (!state) return 'pending';
  switch (String(state).toLowerCase()) {
    case 'paid':      return 'completed';
    case 'pending':   return 'pending';
    case 'expired':
    case 'not_found': return 'failed';
    default:          return 'pending';
  }
};

// ─── Initier un paiement ─────────────────────────────────────────────────────
const initiate = async ({ transaction, provider, apiKeys }) => {
  const params = new URLSearchParams();
  params.append('api_key',    apiKeys.key1);
  params.append('invoice_id', transaction.internalRef);
  params.append('amount',     String(transaction.amountInProviderCurrency ?? transaction.amountCharged));
  params.append('currency',   transaction.currency || 'USD');

  if (provider.config.returnUrl) {
    params.append('return_url', provider.config.returnUrl);
  }
  if (provider.config.extraParams?.webhookUrl) {
    params.append('notify_url', provider.config.extraParams.webhookUrl);
  }

  // Champs optionnels issus de extraParams (ex: amounts JSON multi-devises)
  const extra = provider.config.extraParams || {};
  if (extra.amounts)   params.append('amounts',   typeof extra.amounts === 'string' ? extra.amounts : JSON.stringify(extra.amounts));
  if (extra.gateway)   params.append('gateway',   extra.gateway);
  if (extra.timeout)   params.append('timeout',   String(extra.timeout));

  const { data } = await axios.post(`${BASE_URL}${CREATE_PATH}`, params.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 30000,
  });

  if (data.status !== 'ok' || !data.pay_url) {
    throw new Error(data.message || 'GsmPayme : erreur lors de la création du paiement.');
  }

  return {
    paymentUrl:      data.pay_url,
    providerRef:     data.intent_id || null,
    providerOrderId: transaction.internalRef,
    raw:             data,
  };
};

// ─── Vérifier le statut (polling de secours ou page de retour) ───────────────
const checkStatus = async ({ transaction, apiKeys }) => {
  const params = new URLSearchParams();
  params.append('action',     'payment_status');
  params.append('api_key',    apiKeys.key1);
  params.append('invoice_id', transaction.internalRef);

  const { data } = await axios.post(`${BASE_URL}${STATUS_PATH}`, params.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 15000,
  });

  if (data.status !== 'ok') {
    return { status: 'pending', raw: data };
  }

  const confirmedAmount = data.amount != null ? Number(data.amount) : null;

  return {
    status:          mapStatus(data.state),
    confirmedAmount,
    raw:             data,
  };
};

// ─── Vérifier et parser un webhook entrant ───────────────────────────────────
// GsmPayme POST : action=mark_paid + data=<JSON string>
// La signature HMAC-SHA256 est dans data.sig — calculée sur le JSON sans sig,
// avec les clés dans l'ordre reçu (ne pas trier).
const verifyWebhook = async ({ body, apiKeys }) => {
  const text = body?.data;
  if (typeof text !== 'string' || body.action !== 'mark_paid') return { valid: false };
  if (!apiKeys.webhookSecret) return { valid: false }; // sans secret, n'importe qui pourrait signer

  let payload;
  try { payload = JSON.parse(text); } catch { return { valid: false }; }
  const received = payload && payload.sig;
  if (typeof received !== 'string' || !/^[0-9a-f]{64}$/i.test(received)) return { valid: false };

  // La signature porte sur le texte envoyé, sans « sig ». Le réécrire changerait 10.00 en 10 ou « \/ » en « / »,
  // et un vrai paiement serait refusé : le texte d'origine est donc essayé d'abord.
  const { sig, ...rest } = payload;
  const original = text.replace(/,\s*"sig"\s*:\s*"[^"]*"|"sig"\s*:\s*"[^"]*"\s*,?/, '');
  const matches = (content) => crypto.timingSafeEqual(
    crypto.createHmac('sha256', apiKeys.webhookSecret).update(content).digest(),
    Buffer.from(received, 'hex'),
  );
  if (!matches(original) && !matches(JSON.stringify(rest))) return { valid: false };

  return {
    valid: true,
    internalRef: payload.invoice_id || null,
    status: 'completed', // GsmPayme n'envoie cette confirmation qu'une fois payé
    confirmedAmount: payload.amount != null ? Number(payload.amount) : null,
    raw: rest,
  };
};

/** Lecture seule : cherche une facture inexistante ; aucune facture n'est créée. */
const testConnection = async ({ apiKeys }) => {
  const params = new URLSearchParams({ action: 'payment_status', api_key: apiKeys.key1, invoice_id: `TEST-${Date.now()}` });
  const { data } = await axios.post(`${BASE_URL}${STATUS_PATH}`, params.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000, validateStatus: (s) => s < 500,
  });
  const message = String(data?.message || data?.error || '');
  return { ok: data?.status === 'ok' || /not.?found|introuvable/i.test(`${message} ${data?.state || ''}`), message };
};

module.exports = { initiate, checkStatus, verifyWebhook, testConnection };
