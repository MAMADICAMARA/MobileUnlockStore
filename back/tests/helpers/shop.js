'use strict';
// Boutique complète pour les tests : vraie application, base en mémoire, faux fournisseur local,
// GsmPayme simulé, e-mails capturés. Rien ne sort de la machine.

const http = require('http');
const axios = require('axios');
const request = require('supertest');
const db = require('./db');
const { signSession } = require('../../utils/session');
const { encrypt } = require('../../utils/encryption');
const { outbox } = require('../../utils/mailer');
const { configureFinance } = require('./finance');
const { configureSecurity } = require('./security');

const M = (name) => require(`../../models/${name}`);
const SIGNING_KEY = 'secret-webhook-de-test';

module.exports = function openShop() {
  const app = require('../../app');
  const supplier = { order: 'ok', tracking: 'in-process', calls: [] };
  const gsm = { state: 'pending', amount: undefined, calls: [], down: false };
  let server;
  let n = 0;

  const supplierRoute = (url, method) => {
    const ok = (data) => [200, { status: 'success', code: 200, message: 'OK', data }];
    const fail = (code, message) => [code, { status: 'error', code, message }];
    if (url === '/order' && method === 'POST') {
      if (supplier.order === 'refused') return fail(400, 'Invalid field value');
      if (supplier.order === 'key') return fail(401, 'Unauthorized token');
      if (supplier.order === 'funds') return fail(402, 'Insufficient balance');
      n += 1;
      return ok([[{ order_uuid: `UUID-${n}`, amount: 2.5, currency_code: 'USD', reference_id: null }]]);
    }
    if (url.startsWith('/order?')) {
      if (supplier.tracking === 'key') return fail(401, 'Unauthorized token');
      return ok({
        order_uuid: new URLSearchParams(url.split('?')[1]).get('order_uuid'),
        status: supplier.tracking, replay: supplier.tracking === 'success' ? 'CODE-OK' : null, quantity: 1,
      });
    }
    if (url === '/account') {
      if (supplier.order === 'key') return fail(401, 'Unauthorized token');
      return ok({
        balance: supplier.order === 'funds' ? 0 : 150, currency_code: 'USD',
        capabilities: { order_status: { version: 1, mode: 'polling', path: 'order_query', lookup: 'order_uuid', available: true, bulk: true }, feedback: { callback: false, polling: true } },
      });
    }
    return fail(404, 'Not found');
  };

  beforeAll(async () => {
    await db.connect();
    await Promise.all(['User', 'Order', 'BalanceMovement', 'ProviderEvent', 'PaymentTransaction'].map((name) => M(name).init()));
    server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString();
      supplier.calls.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
      const [status, body] = supplierRoute(req.url, req.method);
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });

    const realPost = axios.post;
    jest.spyOn(axios, 'post').mockImplementation(async (url, body, options) => {
      if (!String(url).startsWith('https://gsmpayme.com')) return realPost.call(axios, url, body, options);
      gsm.calls.push({ url, body: new URLSearchParams(body) });
      if (gsm.down) throw new Error('GsmPayme injoignable');
      n += 1;
      return {
        data: url.endsWith('payment_create.php')
          ? { status: 'ok', pay_url: 'https://exemple.invalid/payer', intent_id: `INT-${n}` }
          : { status: 'ok', state: gsm.state, amount: gsm.amount },
      };
    });
  });

  beforeEach(async () => {
    await db.clearAll();
    // Paramètres financiers et taux de TEST (l'application n'a aucune valeur par défaut, ADR-002).
    await configureFinance();
    await configureSecurity(); // seuils de sécurité des comptes de TEST (aucun par défaut non plus)
    Object.assign(supplier, { order: 'ok', tracking: 'in-process', calls: [] });
    Object.assign(gsm, { state: 'pending', amount: undefined, calls: [], down: false });
    outbox.length = 0;
    for (const level of ['log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {});
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    server.close();
    await db.disconnect();
  });

  let address = 0;
  /** Appel de l'API ; une adresse différente à chaque fois, car les limites de débit ont leur propre test. */
  const api = async (method, url, { as, body, headers = {}, from } = {}) => {
    address += 1;
    const r = request(app)[method.toLowerCase()](url)
      .set('X-Forwarded-For', from || `10.${(address >> 16) & 255}.${(address >> 8) & 255}.${address & 255}`).set(headers);
    if (as) r.set('Authorization', `Bearer ${as.token}`);
    const res = await (body === undefined ? r : r.send(body));
    return { status: res.status, body: res.body, headers: res.headers };
  };

  const account = async (role = 'client', extra = {}) => {
    n += 1;
    const user = await M('User').create({
      name: `Essai ${n}`, email: `essai${n}@test.local`, password: 'MotDePasse#2026', role, balance: 0,
      isEmailVerified: true, lastLoginAt: new Date(), ...extra,
    });
    return {
      user, id: String(user._id), email: user.email, token: signSession(user),
      balance: async () => (await M('User').findById(user._id).lean()).balance,
      notices: () => M('Notification').find({ userId: user._id }).lean(),
      mails: () => outbox.filter((mail) => mail.to === user.email),
    };
  };

  const provider = (extra = {}) => {
    n += 1;
    return M('Provider').create({
      name: 'Faux', slug: `faux${n}`, integrationType: 'dhru_fusion_pro', isActive: true, automationEnabled: true,
      apiConfig: { baseUrl: `http://127.0.0.1:${server.address().port}`, apiKey: encrypt('jeton') },
      catalogSync: { lastSyncAt: new Date(), lastSuccessAt: new Date() }, // catalogue à jour (contrôle de fraîcheur strict)
      ...extra,
    });
  };
  /**
   * Produit du catalogue. Par défaut : coût 10 000 GNF, bénéfice fixe 500 → prix de vente 11 000 GNF,
   * tarifé avec les paramètres de test. sellingPrice: null → jamais tarifé ; un sellingPrice impossible
   * à obtenir avec les règles (sous le coût, hors arrondi, devise inconnue) → ancien produit non tarifé.
   */
  const product = async (from, extra = {}) => {
    n += 1;
    const doc = {
      providerId: from._id, externalId: String(1000 + n), name: `Article ${n}`, serviceType: 'server',
      price: 10_000, currency: 'GNF', sellingPrice: 11_000, isPublished: true, available: true,
      fields: [{ name: 'username', label: 'Username', required: true }, { name: 'Quantity', label: 'Quantity', type: 'number', required: false }],
      ...extra,
    };
    if (doc.sellingPrice !== null && !('pricing' in extra)) {
      const { currentSettings } = require('../../services/finance/settings');
      const { currentRates } = require('../../services/finance/rates');
      const { planReprice, costNow } = require('../../services/finance/repricing');
      const [settings, rates] = [await currentSettings(), await currentRates()];
      try {
        const cost = costNow(doc, rates, settings);
        const benefitValue = doc.sellingPrice - cost.markedCostGnf;
        if (benefitValue >= 0) {
          const plan = planReprice({ ...doc, isPublished: false }, { rates, settings, origin: 'admin', benefit: { benefitMode: 'fixed', benefitValue } });
          if (plan.set.sellingPrice === doc.sellingPrice) Object.assign(doc, { pricing: plan.set.pricing });
        }
      } catch { /* ancien produit non tarifable : laissé tel quel */ }
    }
    return M('ProviderCatalogItem').create(doc);
  };
  const buy = (who, item, { data = { username: 'x' }, ...rest } = {}) => api('POST', '/api/orders', {
    as: who, body: { catalogItemId: String(item._id), userSubmittedData: data, ...rest },
  });

  const tick = (now) => require('../../services/providerEngine/worker').runWorkerTick(now ? { now } : {});
  const later = (minutes) => new Date(Date.now() + minutes * 60_000);
  const settle = (ms = 40) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const purchases = () => supplier.calls.filter((call) => call.method === 'POST' && call.url === '/order');
  const sentFields = () => [].concat(purchases().at(-1).body[0].fields)[0];

  const gsmpayme = () => M('PaymentProvider').create({
    name: 'GsmPayme', slug: 'gsmpayme', type: 'crypto', isActive: true, environment: 'production',
    apiKeys: { key1: encrypt('cle'), webhookSecret: encrypt(SIGNING_KEY) },
    limits: { minAmount: 10, maxAmount: 10000, currency: 'USDT', exchangeRateToProviderCurrency: 10000 },
    fees: { enabled: true, type: 'percentage', percentage: 1.5, appliedTo: 'client' },
    config: { returnUrl: 'http://localhost/ok', cancelUrl: 'http://localhost/non' },
  });
  const openPayments = () => M('PaymentSettings').create({ key: 'global', automaticPaymentEnabled: true });

  return { app, api, M, account, provider, product, buy, tick, later, settle, purchases, sentFields, supplier, gsm, gsmpayme, openPayments, outbox, SIGNING_KEY };
};
