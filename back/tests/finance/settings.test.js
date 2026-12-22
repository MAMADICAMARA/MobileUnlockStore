'use strict';
// Paramètres financiers en base, règles strictes (ADR-002) : vraie application, base en mémoire.

const mongoose = require('mongoose');
const openShop = require('../helpers/shop');
const { TEST_SETTINGS } = require('../helpers/finance');
const { runCatalogSchedulerTick } = require('../../services/providerEngine/catalogScheduler');
const { currentRates } = require('../../services/finance/rates');

const { api, M, account, provider, product, buy, gsmpayme, openPayments } = openShop();

const withTwoFactor = { twoFactorEnabled: true, twoFactorSecret: 'SECRET' };
const CODE = '123456'; // __mocks__/otplib.js

/** Base sans aucun paramètre ni taux : l'état d'une installation neuve. */
const wipeFinance = () => Promise.all([
  mongoose.connection.collection('financesettings').deleteMany({}),
  mongoose.connection.collection('exchangerates').deleteMany({}),
]);

const save = (as, body) => api('POST', '/api/admin/finance/settings', { as, body: { code: CODE, confirm: true, reason: 'Ajustement validé', ...body } });

describe('installation neuve : aucune valeur par défaut, tout est refusé proprement', () => {
  test('aucun taux inventé, ventes, tarification, synchronisation et saisies refusées', async () => {
    const admin = await account('admin', withTwoFactor);
    const client = await account('client', { balance: 1_000_000 });
    const from = await provider();
    const item = await product(from);
    const blank = await product(from, { price: 15.5, currency: 'USDT', isPublished: false, sellingPrice: null });
    await wipeFinance();

    expect(await currentRates()).toEqual({ USD: null, USDT: null });
    expect(await M('ExchangeRate').countDocuments()).toBe(0); // rien n'est créé en lisant

    const sale = await buy(client, item);
    expect([sale.status, sale.body.code]).toEqual([400, 'PRICE_UPDATING']);
    expect(await client.balance()).toBe(1_000_000);

    const expectNotConfigured = (r) => expect([r.status, r.body.code]).toEqual([409, 'FINANCE_NOT_CONFIGURED']);
    expectNotConfigured(await api('POST', '/api/admin/finance/pricing-preview', { as: admin, body: { catalogItemId: String(blank._id), benefitMode: 'fixed', benefitValue: 1 } }));
    expectNotConfigured(await api('POST', '/api/admin/finance/reprice', { as: admin }));
    expectNotConfigured(await api('PATCH', `/api/providers/${from._id}/catalog/${blank._id}`, { as: admin, body: { benefitMode: 'fixed', benefitValue: 1, isPublished: true } }));
    expectNotConfigured(await api('POST', `/api/providers/${from._id}/catalog`, { as: admin, body: {} }));
    expectNotConfigured(await api('POST', '/api/admin/finance/rates', { as: admin, body: { currency: 'USD', rateGnf: 10_000, code: CODE } }));
    expectNotConfigured(await api('POST', '/api/admin/withdrawals', { as: admin, body: { date: '2026-12-01', amountGnf: 100_000, feeRatePercent: '2' } }));

    // Les modifications sans effet sur le prix restent possibles.
    const image = await api('PATCH', `/api/providers/${from._id}/catalog/${blank._id}`, { as: admin, body: { publishedGroup: 'Outils' } });
    expect(image.status).toBe(200);

    expect(await runCatalogSchedulerTick()).toEqual([{ providerId: null, outcome: 'not_configured' }]);

    const status = await api('GET', '/api/admin/finance/status', { as: admin });
    expect(status.body.data).toMatchObject({ ready: false, salesOpen: false, settings: null, rates: { USD: null, USDT: null } });
    expect(status.body.data.steps.find((s) => s.key === 'twoFactor').done).toBe(true);
  });

  test('mise en service dans l’ordre : paramètres, taux, recalcul, puis vente', async () => {
    const admin = await account('admin', withTwoFactor);
    const client = await account('client', { balance: 1_000_000 });
    const item = await product(await provider(), { price: 15.5, currency: 'USDT', sellingPrice: 180_000, pricing: null });
    await wipeFinance();

    const first = await save(admin, { values: TEST_SETTINGS, expectedVersion: null });
    expect(first.status).toBe(201);
    expect(first.body.data.settings).toMatchObject({ version: 1, previousVersion: null });
    // Sans taux USDT (aucun taux deviné) : configuration incomplète, le produit n'est ni modifié ni dépublié,
    // mais il ne se vend pas.
    expect(first.body.data.repricing).toMatchObject({ repriced: 0, blocked: 0 });
    const waiting = await M('ProviderCatalogItem').findById(item._id).lean();
    expect(waiting).toMatchObject({ isPublished: true, sellingPrice: 180_000 });
    expect(waiting.pricing ?? null).toBeNull();
    const early = await buy(client, item);
    expect([early.status, early.body.code]).toEqual([400, 'PRICE_UPDATING']);

    const rate = await api('POST', '/api/admin/finance/rates', { as: admin, body: { currency: 'USDT', rateGnf: 10_000, code: CODE } });
    expect(rate.status).toBe(201);
    expect(rate.body.data.previous).toBeNull(); // premier taux : pas de contrôle de variation
    // Taux saisi : l'ancien prix couvre le coût majoré (15,5 × 10 000 + 5 % = 162 750), il est gardé.
    expect(await M('ProviderCatalogItem').findById(item._id).lean()).toMatchObject({
      isPublished: true, sellingPrice: 180_000,
      pricing: { benefitMode: 'fixed', benefitValue: 17_250, markedCostGnf: 162_750, settingsVersion: 1, blockedReason: null },
    });

    const status = await api('GET', '/api/admin/finance/status', { as: admin });
    expect(status.body.data.steps.filter((s) => !s.done).map((s) => s.key)).toEqual(['rateUSD']);
    expect((await buy(client, item)).status).toBe(201);
    expect(await client.balance()).toBe(820_000);
  });
});

describe('validation stricte : une seule erreur et rien n’est écrit', () => {
  const cases = [
    ['clé manquante', (v) => { const { markupBps, ...rest } = v; return rest; }, 'markupBps'],
    ['clé inconnue', (v) => ({ ...v, tauxSecret: 1 }), 'tauxSecret'],
    ['texte au lieu d’un nombre', (v) => ({ ...v, markupBps: '500' }), 'markupBps'],
    ['nombre décimal', (v) => ({ ...v, priceStepGnf: 100.5 }), 'priceStepGnf'],
    ['valeur négative', (v) => ({ ...v, markupBps: -1 }), 'markupBps'],
    ['null', (v) => ({ ...v, staleAfterMinutes: null }), 'staleAfterMinutes'],
    ['arrondi nul', (v) => ({ ...v, priceStepGnf: 0 }), 'priceStepGnf'],
    ['proportion au-delà de 100 %', (v) => ({ ...v, withdrawalFeeMaxBps: 10_001 }), 'withdrawalFeeMaxBps'],
    ['taux min ≥ taux max', (v) => ({ ...v, rateMinGnf: 20_000 }), 'rateMaxGnf'],
    ['péremption ≤ intervalle', (v) => ({ ...v, staleAfterMinutes: 300 }), 'staleAfterMinutes'],
    ['verrou > intervalle', (v) => ({ ...v, syncLockMinutes: 301 }), 'syncLockMinutes'],
    ['frais min > frais max', (v) => ({ ...v, withdrawalFeeMinBps: 300 }), 'withdrawalFeeMaxBps'],
    ['amortissement sur 1 mois', (v) => ({ ...v, amortizationMinMonths: 1 }), 'amortizationMinMonths'],
  ];

  test.each(cases)('%s', async (_, mutate, key) => {
    const admin = await account('admin', withTwoFactor);
    for (const url of ['/api/admin/finance/settings/preview', '/api/admin/finance/settings']) {
      const r = await api('POST', url, { as: admin, body: { values: mutate({ ...TEST_SETTINGS, markupBps: 600 }), expectedVersion: 1, reason: 'Essai', confirm: true, code: CODE } });
      expect([r.status, r.body.code]).toEqual([400, 'INVALID_SETTINGS']);
      expect(Object.keys(r.body.errors)).toContain(key);
    }
    expect(await M('FinanceSettings').countDocuments()).toBe(1);
  });
});

describe('modification sûre des paramètres', () => {
  test('double authentification, motif, version attendue et confirmation obligatoires', async () => {
    const plain = await account('admin');
    const admin = await account('admin', withTwoFactor);
    const values = { ...TEST_SETTINGS, autoSyncIntervalMinutes: 240 };

    expect((await save(plain, { values, expectedVersion: 1 })).body.code).toBe('TWO_FACTOR_REQUIRED');
    expect((await save(admin, { values, expectedVersion: 1, code: '000000' })).body.code).toBe('TWO_FACTOR_INVALID');
    expect((await save(admin, { values, expectedVersion: 1, reason: ' ' })).body.code).toBe('REASON_REQUIRED');
    const stale = await save(admin, { values, expectedVersion: null });
    expect([stale.status, stale.body.code, stale.body.currentVersion]).toEqual([409, 'SETTINGS_CHANGED', 1]);
    const unconfirmed = await save(admin, { values, expectedVersion: 1, confirm: undefined });
    expect([unconfirmed.status, unconfirmed.body.code]).toEqual([409, 'CONFIRMATION_REQUIRED']);
    expect(unconfirmed.body.changes).toEqual([{ key: 'autoSyncIntervalMinutes', label: expect.any(String), before: 300, after: 240 }]);
    expect((await save(admin, { values: TEST_SETTINGS, expectedVersion: 1 })).body.code).toBe('NO_CHANGE');
    expect(await M('FinanceSettings').countDocuments()).toBe(1);

    const ok = await save(admin, { values, expectedVersion: 1 });
    expect(ok.status).toBe(201);
    expect(ok.body.data.settings).toMatchObject({ version: 2, previousVersion: 1, reason: 'Ajustement validé' });
    expect(ok.body.data.repricing).toBeNull(); // un intervalle ne touche pas les prix
    // Deux enregistrements depuis la même version : le second est refusé.
    expect((await save(admin, { values: { ...values, syncRetryMinutes: 20 }, expectedVersion: 1 })).body.code).toBe('SETTINGS_CHANGED');

    const log = await M('ActivityLog').findOne({ action: 'FINANCE_SETTINGS_CHANGED' }).lean();
    expect(log).toBeTruthy();
  });

  test('l’historique ne se réécrit pas', async () => {
    await expect(M('FinanceSettings').updateOne({ version: 1 }, { $set: { 'values.markupBps': 1 } })).rejects.toThrow(/ne se modifie pas/);
    await expect(M('FinanceSettings').deleteOne({ version: 1 })).rejects.toThrow(/ne se modifie pas/);
  });

  test('nouvelle majoration : aperçu d’impact sans écriture, puis recalcul automatique et vente au nouveau prix', async () => {
    const admin = await account('admin', withTwoFactor);
    const client = await account('client', { balance: 1_000_000 });
    const item = await product(await provider()); // 10 000 GNF + 5 % + 500 = 11 000
    const values = { ...TEST_SETTINGS, markupBps: 700 };

    const preview = await api('POST', '/api/admin/finance/settings/preview', { as: admin, body: { values } });
    expect(preview.status).toBe(200);
    expect(preview.body.data.impact).toMatchObject({ repriced: 1, blocked: 0, samples: [{ before: 11_000, after: 11_200 }] });
    expect((await M('ProviderCatalogItem').findById(item._id).lean()).sellingPrice).toBe(11_000);
    expect(await M('FinanceSettings').countDocuments()).toBe(1);

    const r = await save(admin, { values, expectedVersion: 1 });
    expect(r.body.data.repricing).toMatchObject({ repriced: 1 });
    expect((await M('ProviderCatalogItem').findById(item._id).lean())).toMatchObject({ sellingPrice: 11_200, pricing: { markupBps: 700, settingsVersion: 2 } });

    const sale = await buy(client, item);
    expect(sale.status).toBe(201);
    const order = await M('Order').findById(sale.body.data._id).lean();
    expect(order.financial).toMatchObject({ markupBps: 700, settingsVersion: 2, sellingPriceGnf: 11_200, clientFeesGnf: null });
  });
});

describe('contrôle strict à l’achat', () => {
  test('ancien produit jamais tarifé : refusé, même s’il couvre le coût', async () => {
    const client = await account('client', { balance: 1_000_000 });
    const item = await product(await provider(), { sellingPrice: 20_000, pricing: null });
    expect((await buy(client, item)).body.code).toBe('PRICE_UPDATING');
  });

  test('taux modifié sans recalcul : le prix enregistré n’est plus exact → refusé', async () => {
    const client = await account('client', { balance: 1_000_000 });
    const item = await product(await provider(), { price: 1, currency: 'USD', sellingPrice: 11_000 }); // 10 000 × 1,05 + 500
    expect(item.pricing.benefitMode).toBe('fixed');
    await M('ExchangeRate').create({ currency: 'USD', rateGnf: 9_000, note: 'baisse sans recalcul' });
    const r = await buy(client, item);
    expect(r.body.code).toBe('PRICE_UPDATING'); // même une baisse : prix attendu 10 000, jamais vendu à 11 000
    expect(await client.balance()).toBe(1_000_000);
  });

  test('fournisseur jamais synchronisé : périmé', async () => {
    const client = await account('client', { balance: 1_000_000 });
    const item = await product(await provider({ catalogSync: {} }));
    expect((await buy(client, item)).body.code).toBe('PRICE_UPDATING');
  });

  test('péremption lue dans les paramètres', async () => {
    const client = await account('client', { balance: 1_000_000 });
    const from = await provider({ catalogSync: { lastSuccessAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
    const item = await product(from);
    expect((await buy(client, item)).status).toBe(201);
    const { configureFinance } = require('../helpers/finance');
    await configureFinance({ values: { autoSyncIntervalMinutes: 30, staleAfterMinutes: 60, syncLockMinutes: 30, syncRetryMinutes: 30, schedulerTickMinutes: 10 }, rates: null });
    await api('POST', '/api/admin/finance/reprice', { as: await account('admin') });
    expect((await buy(client, await M('ProviderCatalogItem').findById(item._id).lean())).body.code).toBe('PRICE_UPDATING');
  });
});

describe('taux de change : bornes des paramètres, saisie stricte', () => {
  test('bornes et seuil de confirmation lus en base ; texte refusé', async () => {
    const admin = await account('admin', withTwoFactor);
    const add = (body) => api('POST', '/api/admin/finance/rates', { as: admin, body: { currency: 'USD', code: CODE, ...body } });
    expect((await add({ rateGnf: '10500' })).body.code).toBe('INVALID_INPUT');
    expect((await add({ rateGnf: 25_000 })).body.message).toMatch(/20 000/);
    expect((await add({ rateGnf: 10_800 })).status).toBe(201);
    expect((await add({ rateGnf: 12_000 })).body.code).toBe('LARGE_CHANGE');

    await save(admin, { values: { ...TEST_SETTINGS, rateMaxGnf: 30_000, rateMaxStepBps: 2_000 }, expectedVersion: 1 });
    expect((await add({ rateGnf: 12_000 })).status).toBe(201);
    const limits = await api('GET', '/api/admin/finance/rates', { as: admin });
    expect(limits.body.data.limits).toEqual({ rateMinGnf: 5_000, rateMaxGnf: 30_000, rateMaxStepBps: 2_000 });
  });
});

describe('retraits, amortissement et modèles de charges', () => {
  test('frais de retrait dans la fourchette des paramètres ; frais incohérent refusé', async () => {
    const admin = await account('admin');
    const add = (body) => api('POST', '/api/admin/withdrawals', { as: admin, body: { date: '2026-12-01', amountGnf: 1_000_000, ...body } });
    expect((await add({ feeRatePercent: '0.5' })).body.message).toMatch(/entre 1 et 2,5 %/);
    expect((await add({ feeRatePercent: '3' })).status).toBe(400);
    expect((await add({ feeGnf: 50_000 })).body.message).toMatch(/incohérent/);
    expect((await add({ feeGnf: 18_000 })).status).toBe(201);
    expect((await add({ feeRatePercent: '2.5' })).body.data.feeGnf).toBe(25_000);
  });

  test('amortissement borné par les paramètres ; devise et catégorie obligatoires', async () => {
    const admin = await account('admin');
    const base = { label: 'Activation', category: 'activation', kind: 'one_off', amount: 500_000, currency: 'GNF', startDate: '2026-12-01', status: 'paid' };
    const add = (body) => api('POST', '/api/admin/expenses', { as: admin, body: { ...base, ...body } });
    expect((await add({ amortizationMonths: 61 })).body.message).toMatch(/entre 2 et 60/);
    expect((await add({ currency: undefined })).body.message).toMatch(/Devise requise/);
    expect((await add({ category: undefined })).body.message).toMatch(/Catégorie requise/);
    expect((await add({ amount: 25, currency: 'USD', rateGnf: undefined })).status).toBe(201);
    await wipeFinance();
    expect((await add({ amount: 25, currency: 'USD' })).body.code).toBe('NO_RATE');
  });

  test('modèles : aucun fourni par le code, saisis, modifiés, désactivés, jamais supprimés', async () => {
    const admin = await account('admin');
    expect((await api('GET', '/api/admin/expense-templates', { as: admin })).body.data).toEqual([]);
    const body = { label: 'Hébergement', category: 'hosting', kind: 'recurring', amount: 25, currency: 'USD', frequency: 'monthly' };
    expect((await api('POST', '/api/admin/expense-templates', { as: admin, body: { ...body, frequency: undefined } })).status).toBe(400);
    const created = await api('POST', '/api/admin/expense-templates', { as: admin, body });
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    const updated = await api('PUT', `/api/admin/expense-templates/${id}`, { as: admin, body: { ...body, amount: 30 } });
    expect(updated.body.data).toMatchObject({ amount: 30, history: [{ action: 'create' }, { action: 'update', before: { amount: 25 }, after: { amount: 30 } }] });
    expect((await api('POST', `/api/admin/expense-templates/${id}/deactivate`, { as: admin })).status).toBe(200);
    expect((await api('GET', '/api/admin/expense-templates', { as: admin })).body.data).toEqual([]);
    expect((await api('GET', '/api/admin/expense-templates?all=1', { as: admin })).body.data).toHaveLength(1);
    await expect(M('ExpenseTemplate').deleteOne({ _id: id })).rejects.toThrow(/ne se supprime pas/);
    const client = await account('client');
    expect((await api('GET', '/api/admin/expense-templates', { as: client })).status).toBe(403);
  });
});

describe('taux d’affichage en dollars (visiteurs hors Guinée)', () => {
  test('public : le taux USD saisi en base, ou null s’il n’y en a pas (jamais de valeur par défaut)', async () => {
    const shown = await api('GET', '/api/system/display-rate');
    expect([shown.status, shown.body.data.rateGnf, shown.body.data.currency]).toEqual([200, 10_000, 'USD']);

    await M('ExchangeRate').create({ currency: 'USD', rateGnf: 10_800, note: 'nouveau taux' });
    expect((await api('GET', '/api/system/display-rate')).body.data.rateGnf).toBe(10_800);

    await wipeFinance();
    const none = await api('GET', '/api/system/display-rate');
    expect([none.status, none.body.data]).toEqual([200, null]);
    expect(await M('ExchangeRate').countDocuments()).toBe(0);
  });
});

describe('moyen de paiement : minimum, maximum et taux saisis, jamais de valeur de secours', () => {
  test('sans limites ni taux : enregistrable, mais ni activable ni utilisable', async () => {
    const admin = await account('admin');
    const client = await account('client');
    await openPayments();
    const service = await gsmpayme();
    await mongoose.connection.collection('paymentproviders').updateOne({ _id: service._id }, {
      $set: { isActive: false, 'limits.minAmount': null, 'limits.maxAmount': null, 'limits.exchangeRateToProviderCurrency': null },
    });

    const fresh = await M('PaymentProvider').create({ name: 'Neuf', slug: 'neuf', type: 'crypto', limits: { currency: 'USDT' } });
    expect(fresh.limits).toMatchObject({ minAmount: null, maxAmount: null, exchangeRateToProviderCurrency: null });

    const saved = await api('PUT', `/api/payments/providers/${service._id}`, { as: admin, body: { limits: { minAmount: null, maxAmount: null } } });
    expect(saved.status).toBe(200);
    const toggle = await api('PATCH', `/api/payments/providers/${service._id}/toggle`, { as: admin });
    expect(toggle.status).toBe(400);

    await mongoose.connection.collection('paymentproviders').updateOne({ _id: service._id }, { $set: { isActive: true, 'limits.exchangeRateToProviderCurrency': 10_000 } });
    const pay = await api('POST', '/api/payments/initiate', { as: client, body: { providerId: String(service._id), amount: 20 } });
    expect([pay.status, pay.body.message]).toEqual([400, expect.stringMatching(/pas disponible/)]);
    expect(await M('PaymentTransaction').countDocuments()).toBe(0);
  });
});
