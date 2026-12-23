'use strict';
// Garde-fous de sécurité et de robustesse ajoutés après la revue de la tarification (ADR-001, ADR-002).
// Chaque test verrouille une correction : il échoue si le défaut corrigé revient.

// Faux catalogue pour les fournisseurs dont le slug commence par « cat- » ; les autres gardent le vrai adaptateur.
const fakeCatalog = { items: [] };
jest.mock('../../services/providers', () => {
  const actual = jest.requireActual('../../services/providers');
  return {
    ...actual,
    adapterFor: (provider) => (String(provider.slug || '').startsWith('cat-')
      ? { createContext: () => ({}), getCatalog: async () => fakeCatalog.items }
      : actual.adapterFor(provider)),
  };
});

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const otplib = require('otplib'); // __mocks__/otplib.js
const openShop = require('../helpers/shop');
const { TEST_SETTINGS } = require('../helpers/finance');
const catalog = require('../../services/providerEngine/catalog');
const { runLockedSync } = require('../../services/providerEngine/catalogScheduler');
const { repriceAll } = require('../../services/finance/repricing');
const { addRate } = require('../../services/finance/rates');
const { recordActualCost } = require('../../services/finance/actualCost');
const { TEST_SECURITY } = require('../helpers/security');
const { unchangedSince } = require('../../utils/cas');

const { api, M, account, provider, product, buy } = openShop();
const MAX_FAILED_ATTEMPTS = TEST_SECURITY.maxFailedAttempts; // seuil de TEST enregistré par openShop()

const withTwoFactor = { twoFactorEnabled: true, twoFactorSecret: 'SECRET' };
const CODE = '123456';
const step = (timeStep) => ({ valid: true, delta: 0, timeStep, epoch: timeStep * 30 });

const postRate = (as, body) => api('POST', '/api/admin/finance/rates', { as, body: { code: CODE, ...body } });
const saveSettings = (as, body) => api('POST', '/api/admin/finance/settings', { as, body: { code: CODE, confirm: true, reason: 'Ajustement validé', ...body } });
const patch = (as, item, body) => api('PATCH', `/api/providers/${item.providerId}/catalog/${item._id}`, { as, body });
const oid = (id) => new mongoose.Types.ObjectId(String(id));
/** Écriture d'un autre acteur au même instant (admin, autre recalcul) : bénéfice changé, updatedAt avancé. */
const concurrentBenefitChange = (Item, id, benefitValue) => Item.collection.updateOne(
  { _id: oid(id) }, { $set: { 'pricing.benefitValue': benefitValue, updatedAt: new Date(Date.now() + 5) } },
);
const security = (who) => M('User').findById(who.id).select('+failedLoginAttempts +lockUntil +lastTotpStep').lean();

/** Produit USDT 15,5 publié avec un bénéfice fixe de 17 250 GNF : 180 000 GNF au taux de test (10 000). */
async function pricedProduct(providerExtra = {}) {
  const admin = await account('admin');
  const from = await provider(providerExtra);
  const created = await product(from, { price: 15.5, currency: 'USDT', isPublished: false, sellingPrice: null });
  const r = await patch(admin, created, { benefitMode: 'fixed', benefitValue: 17_250, isPublished: true, publishedCategory: 'Server' });
  expect([r.status, r.body.data && r.body.data.sellingPrice]).toEqual([200, 180_000]);
  return { admin, from, item: r.body.data };
}

describe('double authentification des actions financières', () => {
  test(`codes faux : comptés, blocage au ${MAX_FAILED_ATTEMPTS}e (connexion comprise), alerte unique, journal ; essais neufs après le blocage`, async () => {
    const admin = await account('admin', withTwoFactor);
    for (let attempt = 1; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      const r = await postRate(admin, { currency: 'USD', rateGnf: 10_100, code: '000000' });
      expect([r.status, r.body.code]).toEqual([403, 'TWO_FACTOR_INVALID']);
      expect(r.body.message).toMatch(new RegExp(`${MAX_FAILED_ATTEMPTS - attempt} tentative`));
    }
    const last = await postRate(admin, { currency: 'USD', rateGnf: 10_100, code: '000000' });
    expect([last.status, last.body.code]).toEqual([423, 'ACCOUNT_LOCKED']);

    // Bloqué : même le bon code est refusé, et rien n'est écrit.
    const locked = await postRate(admin, { currency: 'USD', rateGnf: 10_100 });
    expect([locked.status, locked.body.code]).toEqual([423, 'ACCOUNT_LOCKED']);
    expect(await M('ExchangeRate').countDocuments({ rateGnf: 10_100 })).toBe(0);

    // Même compteur que la connexion : la connexion est bloquée aussi.
    const login = await api('POST', '/api/auth/login', { body: { email: admin.email, password: 'MotDePasse#2026' } });
    expect(login.status).toBe(423);

    expect((await admin.notices()).filter((n) => /Compte admin bloqué/.test(n.title))).toHaveLength(1);
    expect(await M('ActivityLog').countDocuments({ action: 'SENSITIVE_CODE_REFUSED' })).toBe(MAX_FAILED_ATTEMPTS + 1);

    // Blocage terminé : le bon code passe et le compteur repart de zéro.
    await M('User').updateOne({ _id: admin.id }, { $set: { lockUntil: new Date(Date.now() - 1000) } });
    expect((await postRate(admin, { currency: 'USD', rateGnf: 10_100 })).status).toBe(201);
    expect(await security(admin)).toMatchObject({ failedLoginAttempts: 0, lockUntil: null });
  });

  test('un code ne sert qu’une fois : rejoué, ancien ou envoyé deux fois en même temps → une seule action', async () => {
    const admin = await account('admin', withTwoFactor);
    const verify = jest.spyOn(otplib, 'verify').mockResolvedValue(step(50_000_000));
    try {
      expect((await postRate(admin, { currency: 'USD', rateGnf: 10_100 })).status).toBe(201);
      const replay = await postRate(admin, { currency: 'USDT', rateGnf: 10_100 });
      expect([replay.status, replay.body.code]).toEqual([403, 'TWO_FACTOR_REPLAY']);

      verify.mockResolvedValue(step(49_999_999)); // code de la période précédente, encore dans la tolérance
      expect((await postRate(admin, { currency: 'USDT', rateGnf: 10_100 })).body.code).toBe('TWO_FACTOR_REPLAY');

      verify.mockResolvedValue(step(50_000_001));
      const both = await Promise.all([
        postRate(admin, { currency: 'USDT', rateGnf: 10_200 }),
        saveSettings(admin, { values: { ...TEST_SETTINGS, markupBps: 600 }, expectedVersion: 1 }),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 403]);
      expect(both.find((r) => r.status === 403).body.code).toBe('TWO_FACTOR_REPLAY');
    } finally {
      verify.mockRestore();
    }
    // Un code rejoué n'est pas un code faux : rien n'est compté.
    expect(await security(admin)).toMatchObject({ failedLoginAttempts: 0, lastTotpStep: 50_000_001 });
  });

  test('un refus métier ne consomme ni ne compte le code (confirmation d’un grand écart de taux)', async () => {
    const admin = await account('admin', withTwoFactor);
    const verify = jest.spyOn(otplib, 'verify').mockResolvedValue(step(60_000_000));
    try {
      const large = await postRate(admin, { currency: 'USD', rateGnf: 12_000 }); // +20 %, seuil de test 10 %
      expect([large.status, large.body.code]).toEqual([409, 'LARGE_CHANGE']);
      expect(verify).not.toHaveBeenCalled();
      const confirmed = await postRate(admin, { currency: 'USD', rateGnf: 12_000, confirmLargeChange: true });
      expect(confirmed.status).toBe(201);
      expect(verify).toHaveBeenCalledTimes(1);
    } finally {
      verify.mockRestore();
    }
    for (let i = 0; i <= MAX_FAILED_ATTEMPTS; i += 1) {
      const r = await saveSettings(admin, { values: { ...TEST_SETTINGS, priceStepGnf: 0 }, expectedVersion: 1, code: '000000' });
      expect([r.status, r.body.code]).toEqual([400, 'INVALID_SETTINGS']);
    }
    expect((await security(admin)).failedLoginAttempts).toBe(0);
  });

  test('sans double authentification activée : refus, même avec un code', async () => {
    const admin = await account('admin');
    const r = await postRate(admin, { currency: 'USD', rateGnf: 10_100 });
    expect([r.status, r.body.code]).toEqual([403, 'TWO_FACTOR_REQUIRED']);
  });
});

describe('taux : historique chaîné', () => {
  test('deux nouveaux taux enregistrés en même temps sur la même base : le second est refusé', async () => {
    const admin = await account('admin');
    const ExchangeRate = M('ExchangeRate');
    await ExchangeRate.init();
    const realCreate = ExchangeRate.create.bind(ExchangeRate);
    const spy = jest.spyOn(ExchangeRate, 'create').mockImplementationOnce(async (doc) => {
      await realCreate({ ...doc, rateGnf: 10_300, note: 'autre admin, même instant' });
      return realCreate(doc);
    });
    try {
      await expect(addRate({ currency: 'USD', rateGnf: 10_100, adminId: admin.id })).rejects.toMatchObject({ code: 'RATE_CHANGED', httpStatus: 409 });
    } finally {
      spy.mockRestore();
    }
    // Saisie suivante : chaînée au taux réellement en vigueur.
    const next = await addRate({ currency: 'USD', rateGnf: 10_400, adminId: admin.id });
    const replaced = await ExchangeRate.findOne({ rateGnf: 10_300 }).lean();
    expect(String(next.rate.previousRateId)).toBe(String(replaced._id));
  });
});

describe('écritures de prix simultanées : jamais perdues, toujours sur l’état le plus récent', () => {
  test('recalcul général : produit modifié pendant l’écriture → relu et recalculé, rien n’est écrasé', async () => {
    const { item } = await pricedProduct();
    await M('ExchangeRate').create({ currency: 'USDT', rateGnf: 11_000, effectiveFrom: new Date(Date.now() - 1000) });
    const Item = M('ProviderCatalogItem');
    const realUpdateOne = Item.updateOne.bind(Item);
    const spy = jest.spyOn(Item, 'updateOne').mockImplementationOnce(async (...args) => {
      const changed = await concurrentBenefitChange(Item, item._id, 27_250); // l'admin change le bénéfice au même instant
      expect(changed.modifiedCount).toBe(1);
      return realUpdateOne(...args);
    });
    let summary;
    try {
      summary = await repriceAll({ origin: 'rate' });
    } finally {
      spy.mockRestore();
    }
    expect(summary).toMatchObject({ repriced: 1, skipped: 0 });
    const doc = await Item.findById(item._id).lean();
    // 15,5 × 11 000 = 170 500 ; + 5 % = 179 025 ; + 27 250 = 206 275 → 206 300
    expect(doc.pricing).toMatchObject({ benefitValue: 27_250, rateGnf: 11_000 });
    expect(doc.sellingPrice).toBe(206_300);
  });

  test('synchronisation : un bénéfice changé par l’admin pendant l’écriture n’est pas perdu, le nouveau coût est appliqué', async () => {
    const { item, from } = await pricedProduct({ slug: `cat-guard-${Date.now()}` });
    fakeCatalog.items = [{
      externalId: item.externalId, name: item.name, price: 16, currency: 'USDT', available: true,
      quantity: { enabled: false, min: null, max: null }, fields: item.fields || [],
    }];
    const Item = M('ProviderCatalogItem');
    const realBulkWrite = Item.bulkWrite.bind(Item);
    const spy = jest.spyOn(Item, 'bulkWrite').mockImplementationOnce(async (ops, options) => {
      const changed = await concurrentBenefitChange(Item, item._id, 27_250);
      expect(changed.modifiedCount).toBe(1);
      return realBulkWrite(ops, options);
    });
    try {
      const stats = await runLockedSync(from._id);
      expect(stats.aborted).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
    const doc = await Item.findById(item._id).lean();
    // 16 × 10 000 = 160 000 ; + 5 % = 168 000 ; + 27 250 = 195 250 → 195 300
    expect(doc).toMatchObject({ price: 16, sellingPrice: 195_300, isPublished: true });
    expect(doc.pricing.benefitValue).toBe(27_250);
  });

  test('fiche produit : taux changé pendant le calcul → recalculé aussitôt, vendable sans attendre', async () => {
    const admin = await account('admin');
    const from = await provider();
    const created = await product(from, { price: 15.5, currency: 'USDT', isPublished: false, sellingPrice: null });
    const Item = M('ProviderCatalogItem');
    const realFindOneAndUpdate = Item.findOneAndUpdate.bind(Item);
    const spy = jest.spyOn(Item, 'findOneAndUpdate').mockImplementationOnce((...args) => {
      // Le taux change entre le calcul et l'écriture (la requête garde son chaînage .lean()).
      const query = realFindOneAndUpdate(...args);
      const exec = query.exec.bind(query);
      query.exec = async (...rest) => {
        await M('ExchangeRate').create({ currency: 'USDT', rateGnf: 11_000, effectiveFrom: new Date(Date.now() - 1) });
        return exec(...rest);
      };
      return query;
    });
    let r;
    try {
      r = await patch(admin, created, { benefitMode: 'fixed', benefitValue: 17_250, isPublished: true, publishedCategory: 'Server' });
    } finally {
      spy.mockRestore();
    }
    // 15,5 × 11 000 = 170 500 ; + 5 % = 179 025 ; + 17 250 = 196 275 → 196 300
    expect([r.status, r.body.data.sellingPrice]).toEqual([200, 196_300]);
    const doc = await Item.findById(created._id).lean();
    expect(doc.pricing.rateGnf).toBe(11_000);
    const client = await account('client', { balance: 1_000_000 });
    expect((await buy(client, doc)).status).toBe(201);
  });
});

describe('écriture conditionnelle (utils/cas.js)', () => {
  test('une valeur lue absente devient null, jamais undefined (Mongoose retirerait la clé du filtre)', () => {
    expect(unchangedSince({ _id: 'a', updatedAt: undefined })).toEqual({ _id: 'a', updatedAt: null });
    expect(unchangedSince({ _id: 'a', price: 0, currency: undefined }, ['price', 'currency'])).toEqual({ _id: 'a', price: 0, currency: null });
    expect(() => unchangedSince({ updatedAt: new Date() })).toThrow(/sans identifiant/);
  });

  test('produit ancien sans updatedAt : l’écriture reste conditionnelle', async () => {
    const { item } = await pricedProduct();
    const Item = M('ProviderCatalogItem');
    await Item.collection.updateOne({ _id: oid(item._id) }, { $unset: { updatedAt: '' } });
    const read = await Item.findById(item._id).lean();
    await Item.collection.updateOne({ _id: oid(item._id) }, { $set: { updatedAt: new Date() } }); // écrit par un autre
    expect((await Item.updateOne(unchangedSince(read), { $set: { name: 'écrasé' } })).matchedCount).toBe(0);
  });

  test('aucun filtre conditionnel écrit à la main dans le code (toujours unchangedSince)', () => {
    const ROOT = path.resolve(__dirname, '../..');
    const sources = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return ['node_modules', 'tests', '__mocks__', 'coverage'].includes(e.name) ? [] : sources(full);
      return e.name.endsWith('.js') ? [full] : [];
    });
    const offenders = sources(ROOT)
      .filter((file) => /\{\s*_id:[^}]*\bupdatedAt:\s*[\w.]+\.updatedAt\b/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});

describe('verrou de synchronisation', () => {
  test('une synchronisation ne libère jamais le verrou repris par une autre après l’expiration du sien', async () => {
    const from = await provider({ slug: `cat-lock-${Date.now()}` });
    const other = new Date(Date.now() + 60 * 60 * 1000);
    const spy = jest.spyOn(catalog, 'syncCatalog').mockImplementation(async (id) => {
      await M('Provider').updateOne({ _id: id }, { $set: { 'catalogSync.lockedUntil': other } });
      return { total: 0 };
    });
    try {
      await runLockedSync(from._id);
    } finally {
      spy.mockRestore();
    }
    expect((await M('Provider').findById(from._id).lean()).catalogSync.lockedUntil).toEqual(other);
  });
});

describe('mise en service : un taux manquant ne dépublie jamais', () => {
  test('chaque devise attend son taux, synchronisation comprise ; l’ancien prix est gardé à la saisie du taux', async () => {
    const admin = await account('admin', withTwoFactor);
    const from = await provider({ slug: `cat-setup-${Date.now()}` });
    const usd = await product(from, { price: 10, currency: 'USD', sellingPrice: 120_000, pricing: null });
    const usdt = await product(from, { price: 15.5, currency: 'USDT', sellingPrice: 180_000, pricing: null });
    await Promise.all(['financesettings', 'exchangerates'].map((name) => mongoose.connection.collection(name).deleteMany({})));
    const Item = M('ProviderCatalogItem');
    const untouched = async (id) => {
      const doc = await Item.findById(id).lean();
      expect(doc.isPublished).toBe(true);
      expect(doc.pricing ?? null).toBeNull();
      return doc;
    };

    // Premiers paramètres, aucun taux : rien n'est tarifé ni dépublié (les ventes restent refusées à l'achat).
    const first = await saveSettings(admin, { values: TEST_SETTINGS, expectedVersion: null });
    expect([first.status, first.body.data.repricing]).toEqual([201, expect.objectContaining({ repriced: 0, blocked: 0 })]);
    await untouched(usd._id);
    await untouched(usdt._id);

    // L'admin ne peut pas tarifer sans taux : refus explicite, rien n'est écrit.
    const early = await patch(admin, usdt, { benefitMode: 'fixed', benefitValue: 1_000 });
    expect([early.status, early.body.code]).toEqual([400, 'NO_RATE']);
    await untouched(usdt._id);

    // Synchronisation pendant la mise en service : nouveau prix fournisseur enregistré, produit ni tarifé ni dépublié.
    fakeCatalog.items = [usd, usdt].map((p) => ({
      externalId: p.externalId, name: p.name, price: p === usdt ? 16 : p.price, currency: p.currency, available: true,
      quantity: { enabled: false, min: null, max: null }, fields: [{ name: 'username', label: 'Username', required: true }],
    }));
    expect((await runLockedSync(from._id)).aborted).toBeUndefined();
    expect((await untouched(usdt._id)).price).toBe(16);

    // Taux USD : le produit USD garde son prix (10 × 10 000 + 5 % = 105 000 ≤ 120 000) ; l'USDT attend toujours.
    expect((await postRate(admin, { currency: 'USD', rateGnf: 10_000 })).status).toBe(201);
    expect(await Item.findById(usd._id).lean()).toMatchObject({ isPublished: true, sellingPrice: 120_000, pricing: { benefitMode: 'fixed', benefitValue: 15_000 } });
    await untouched(usdt._id);

    // Taux USDT : calcul sur le prix synchronisé (16 × 10 000 + 5 % = 168 000 ≤ 180 000), ancien prix gardé.
    expect((await postRate(admin, { currency: 'USDT', rateGnf: 10_000 })).status).toBe(201);
    expect(await Item.findById(usdt._id).lean()).toMatchObject({
      isPublished: true, sellingPrice: 180_000, pricing: { benefitMode: 'fixed', benefitValue: 12_000, markedCostGnf: 168_000 },
    });
    expect((await admin.notices()).filter((n) => /dépublié/.test(n.title))).toHaveLength(0);
  });
});

describe('coût réel', () => {
  test('appels simultanés : une seule alerte ; gravité en baisse : aucune nouvelle alerte', async () => {
    const { admin, item } = await pricedProduct();
    const client = await account('client', { balance: 1_000_000 });
    const { body } = await buy(client, item);
    const id = body.data._id;

    await M('Order').updateOne({ _id: id }, { $set: { providerAmount: 19, providerCurrency: 'USDT' } }); // 190 000 > 180 000 payés
    await Promise.all([recordActualCost(id), recordActualCost(id), recordActualCost(id)]);
    await M('Order').updateOne({ _id: id }, { $set: { providerAmount: 17, providerCurrency: 'USDT' } }); // moins grave
    expect((await recordActualCost(id)).alert).toBe('over_marked_cost');

    const titles = (await admin.notices()).map((n) => n.title);
    expect(titles.filter((t) => /vendue à perte/.test(t))).toHaveLength(1);
    expect(titles.filter((t) => /au-dessus du coût majoré/.test(t))).toHaveLength(0);
  });
});

describe('saisies du récapitulatif', () => {
  test('retrait : frais et taux saisis ensemble doivent concorder', async () => {
    const admin = await account('admin');
    const send = (body) => api('POST', '/api/admin/withdrawals', { as: admin, body: { date: '2026-12-01', amountGnf: 1_000_000, ...body } });
    const mismatch = await send({ feeRatePercent: '2', feeGnf: 15_000 }); // 1,5 % ≠ 2 %
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.message).toMatch(/incohérents/);
    expect((await send({ feeRatePercent: '2', feeGnf: 20_000 })).status).toBe(201);
  });

  test('charge : catégorie et devise obligatoires jusque dans le modèle (aucune valeur par défaut)', async () => {
    await expect(M('Expense').create({ label: 'x', kind: 'one_off', amount: 1, amountGnf: 1, startDate: new Date() }))
      .rejects.toThrow(/category|currency/);
  });
});

describe('aucune valeur métier en dur (garde-fou statique, ADR-002)', () => {
  const ROOT = path.resolve(__dirname, '../../..');
  const filesOf = (rel) => {
    const full = path.join(ROOT, rel);
    if (!fs.statSync(full).isDirectory()) return [full];
    return fs.readdirSync(full).filter((f) => /\.(js|jsx)$/.test(f)).map((f) => path.join(full, f));
  };
  const read = (file) => fs.readFileSync(file, 'utf8');
  const listFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', 'tests', 'dist', '__mocks__', 'coverage'].includes(e.name) ? [] : listFiles(full);
    return /\.(js|jsx)$/.test(e.name) ? [full] : [];
  });

  // Seules constantes numériques admises dans le code de la finance et des seuils de sécurité : unités, capacités,
  // délais techniques, normes citées. Une valeur métier (taux, majoration, frais, seuil, intervalle, montant) va en
  // base : paramètres financiers ou seuils de sécurité des comptes.
  const TECHNICAL = new Set([
    'MICRO', 'BPS', 'FULL_BPS', 'MINUTE_MS', 'DAY_MS', // unités
    'MAX_SOURCE_MICRO', 'MAX_AMOUNT_MICRO', 'MAX_RANGE_DAYS', 'MAX_ORDERS_LISTED', // capacités et fautes de frappe
    'MAX_WRITE_ATTEMPTS', 'WAIT_FOR_SETTINGS_MS', 'MAX_INPUT_BYTES', 'WAIT_MS', 'WAIT_TRIES', // concurrence et attente
    'PREVIEW_DELAY_MS', 'REFRESH_MS', // affichage
    'TOTP_STEP_SECONDS', 'NIST_MAX_FAILED_ATTEMPTS', // normes citées (RFC 6238, NIST SP 800-63B), pas des choix
  ]);
  const CHECKED_FILES = [
    'back/services/accountSecurity.js', 'back/models/SecuritySettings.js', 'back/routes/admin/security.js', 'back/routes/admin/confirm.js',
    'front/src/pages/admin/AdminSecuritySettingsPage.jsx',
    'back/services/finance', 'back/routes/admin/finance.js', 'back/routes/admin/recap.js', 'back/utils/totp.js',
    'back/services/providerEngine/catalog.js', 'back/services/providerEngine/catalogScheduler.js', 'back/services/orders.js',
    'front/src/pages/admin/finance', 'front/src/pages/admin/recap', 'front/src/pages/admin/AdminFinanceSettingsPage.jsx',
    'front/src/pages/admin/AdminRecapPage.jsx', 'front/src/components/admin/PricingPanel.jsx', 'front/src/components/admin/FinanceAlert.jsx',
    'front/src/hooks/useCurrency.js', 'front/src/hooks/useFinanceStatus.js', 'front/src/utils/pricing.js',
    'front/src/pages/client/AddFundsPage.jsx', 'front/src/pages/admin/PaymentProviderConfig.jsx', 'front/src/pages/admin/ProviderCatalogPage.jsx',
  ].flatMap(filesOf);

  test('aucune constante numérique hors de la liste technique', () => {
    const offenders = [];
    for (const file of CHECKED_FILES) {
      for (const [, name] of read(file).matchAll(/^\s*(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*[-(]?\s*\d/gm)) {
        if (!TECHNICAL.has(name)) offenders.push(`${path.relative(ROOT, file)} : ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test('aucun ancien nom de valeur en dur ni taux de secours, nulle part dans le code', () => {
    const FORBIDDEN = [
      /\bGN_RATE\b/, /\bMIN_AMOUNT\b/, /\bMARKUP_BPS\b/, /\bPRICE_STEP_GNF\b/, /\bMAX_BENEFIT_(GNF|PERCENT_BPS)\b/,
      /\bDEFAULT_RATE\b/, /\bSEED_RATES?\b/, /exchangeRateToProviderCurrency\s*\|\|/,
      // Seuils de sécurité des comptes : en base (services/accountSecurity.js), plus aucune constante.
      /config\/accountSecurity/, /\bMAX_FAILED_ATTEMPTS\b/, /\bLOCK_DURATION_MS\b/, /\bTOTP_TOLERANCE_S\b/, /bloqué pendant 15 minutes/,
    ];
    const offenders = [];
    for (const file of [...listFiles(path.join(ROOT, 'back')), ...listFiles(path.join(ROOT, 'front/src'))]) {
      const source = read(file);
      for (const pattern of FORBIDDEN) if (pattern.test(source)) offenders.push(`${path.relative(ROOT, file)} : ${pattern}`);
    }
    expect(offenders).toEqual([]);
  });
});
