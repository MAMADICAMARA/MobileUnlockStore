'use strict';
// Phase 4 : instantané figé sur la commande, coût réel, prix attendu par le client, fraîcheur des prix,
// synchronisation planifiée sous verrou et coupe-circuit global.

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

const openShop = require('../helpers/shop');
const catalog = require('../../services/providerEngine/catalog');
const { runCatalogSchedulerTick, runLockedSync } = require('../../services/providerEngine/catalogScheduler');
const { recordActualCost } = require('../../services/finance/actualCost');

const { api, M, account, provider, product, buy, tick } = openShop();
const HOUR = 60 * 60 * 1000;

const patch = (as, item, body) => api('PATCH', `/api/providers/${item.providerId}/catalog/${item._id}`, { as, body });

async function pricedProduct(extra = {}) {
  const admin = await account('admin');
  const from = await provider(extra.provider || {});
  const item = await product(from, { price: 15.5, currency: 'USDT', isPublished: false, sellingPrice: null, ...(extra.item || {}) });
  const r = await patch(admin, item, { benefitMode: 'fixed', benefitValue: 17_250, isPublished: true, publishedCategory: 'Server' });
  expect(r.status).toBe(200);
  return { admin, from, item: r.body.data };
}

describe('instantané financier de la commande (§8, T12)', () => {
  test('figé à la création, jamais renvoyé au client, non modifiable', async () => {
    const { item } = await pricedProduct();
    const client = await account('client', { balance: 1_000_000 });
    const r = await buy(client, item, { data: { username: 'x', Quantity: 2 }, quantity: 2 });
    expect(r.status).toBe(201);
    expect(r.body.data.financial).toBeUndefined();

    const order = await M('Order').findById(r.body.data._id).lean();
    expect(order.financial).toMatchObject({
      sourcePrice: 15.5, sourceCurrency: 'USDT', rateGnf: 10_000, rates: { USD: 10_000, USDT: 10_000 },
      convertedGnf: 155_000, markupGnf: 7_750, markedCostGnf: 162_750, benefitMode: 'fixed', benefitValue: 17_250,
      sellingPriceGnf: 180_000, quantity: 2, markedCostTotalGnf: 325_500, amountGnf: 360_000, estimatedProfitGnf: 34_500, clientFeesGnf: null, settingsVersion: 1,
    });

    await M('Order').updateOne({ _id: order._id }, { $set: { 'financial.sellingPriceGnf': 1, financial: null } });
    expect((await M('Order').findById(order._id).lean()).financial.sellingPriceGnf).toBe(180_000);
  });

  test('coût réel connu à l’acceptation du fournisseur : converti au taux du jour de la commande', async () => {
    const { item } = await pricedProduct();
    const client = await account('client', { balance: 1_000_000 });
    const r = await buy(client, item);
    await tick(); // le faux fournisseur accepte et facture 2,50 USD
    const order = await M('Order').findById(r.body.data._id).lean();
    expect(order.financialActual).toMatchObject({ amount: 2.5, currency: 'USD', costGnf: 25_000, alert: null });
  });

  test('coût réel au-dessus du coût majoré puis du prix payé : une alerte par niveau', async () => {
    const { admin, item } = await pricedProduct();
    const client = await account('client', { balance: 1_000_000 });
    const { body } = await buy(client, item);
    const id = body.data._id;

    await M('Order').updateOne({ _id: id }, { $set: { providerAmount: 17, providerCurrency: 'USDT' } }); // 170 000 > 162 750
    expect((await recordActualCost(id)).alert).toBe('over_marked_cost');
    await recordActualCost(id); // rejoué : pas de seconde alerte
    await M('Order').updateOne({ _id: id }, { $set: { providerAmount: 19, providerCurrency: 'USDT' } }); // 190 000 > 180 000
    expect((await recordActualCost(id)).alert).toBe('loss');

    const titles = (await admin.notices()).map((n) => n.title);
    expect(titles.filter((t) => /au-dessus du coût majoré/.test(t))).toHaveLength(1);
    expect(titles.filter((t) => /vendue à perte/.test(t))).toHaveLength(1);
  });
});

describe('prix attendu par le client', () => {
  test('prix changé entre l’affichage et la commande : 409, rien n’est débité ; confirmé : commandé', async () => {
    const { item } = await pricedProduct();
    const client = await account('client', { balance: 1_000_000 });
    const stale = await buy(client, item, { expectedUnitPrice: 170_000 });
    expect([stale.status, stale.body.code, stale.body.currentUnitPrice]).toEqual([409, 'PRICE_CHANGED', 180_000]);
    expect(await client.balance()).toBe(1_000_000);
    expect((await buy(client, item, { expectedUnitPrice: 180_000 })).status).toBe(201);
    expect((await buy(client, item, { expectedUnitPrice: 'abc' })).status).toBe(400);
  });
});

describe('fraîcheur des prix : ventes arrêtées si le catalogue n’est pas à jour', () => {
  test('changement massif en attente de vérification → vente refusée', async () => {
    const { from, item } = await pricedProduct();
    await M('Provider').updateOne({ _id: from._id }, { $set: { 'catalogSync.pricingHold': { active: true, reason: 'test', since: new Date() } } });
    const client = await account('client', { balance: 1_000_000 });
    expect((await buy(client, item)).body.code).toBe('PRICE_UPDATING');
    expect(await client.balance()).toBe(1_000_000);
  });

  test('dernière synchronisation réussie il y a plus de 10 h → refusée ; il y a 1 h → acceptée', async () => {
    const { from, item } = await pricedProduct();
    const client = await account('client', { balance: 1_000_000 });
    await M('Provider').updateOne({ _id: from._id }, { $set: { 'catalogSync.lastSuccessAt': new Date(Date.now() - 11 * HOUR) } });
    expect((await buy(client, item)).body.code).toBe('PRICE_UPDATING');
    await M('Provider').updateOne({ _id: from._id }, { $set: { 'catalogSync.lastSuccessAt': new Date(Date.now() - HOUR) } });
    expect((await buy(client, item)).status).toBe(201);
  });
});

describe('synchronisation : recalcul et coupe-circuit global', () => {
  const entry = (item, price, extra = {}) => ({
    externalId: item.externalId, name: item.name, price, currency: 'USDT', available: true,
    quantity: { enabled: false, min: null, max: null }, fields: item.fields || [], ...extra,
  });

  async function catalogOf(count) {
    const admin = await account('admin');
    const from = await provider({ slug: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
    const items = [];
    for (let i = 0; i < count; i++) {
      const created = await product(from, { price: 15.5, currency: 'USDT', isPublished: false, sellingPrice: null });
      items.push((await patch(admin, created, { benefitMode: 'fixed', benefitValue: 17_250, isPublished: true, publishedCategory: 'Server' })).body.data);
    }
    return { admin, from, items };
  }

  test('hausse sur un produit sur dix : prix recalculé dans la même écriture, ventes ouvertes', async () => {
    const { from, items } = await catalogOf(10);
    fakeCatalog.items = items.map((item, i) => entry(item, i === 0 ? 16 : 15.5));
    const stats = await runLockedSync(from._id);
    expect(stats.aborted).toBeUndefined();
    expect((await M('ProviderCatalogItem').findById(items[0]._id).lean()).sellingPrice).toBe(185_300);
    expect((await M('ProviderCatalogItem').findById(items[1]._id).lean()).sellingPrice).toBe(180_000);
    const sync = (await M('Provider').findById(from._id).lean()).catalogSync;
    expect(sync.pricingHold.active).toBe(false);
    expect(sync.lastSuccessAt).toBeTruthy();
    expect(new Date(sync.nextAutoSyncAt).getTime()).toBeGreaterThan(Date.now() + 4.9 * HOUR);
    expect(sync.lockedUntil).toBeNull();
  });

  test('plus de 20 % du catalogue touché : rien n’est écrit, ventes suspendues, une alerte ; confirmé : appliqué', async () => {
    const { admin, from, items } = await catalogOf(10);
    fakeCatalog.items = items.map((item, i) => entry(item, i < 3 ? 16 : 15.5)); // 3/10 = 30 %
    const stats = await runLockedSync(from._id);
    expect(stats).toMatchObject({ aborted: true, changedCount: 3, publishedCount: 10 });
    expect((await M('ProviderCatalogItem').findById(items[0]._id).lean())).toMatchObject({ price: 15.5, sellingPrice: 180_000 });
    expect((await M('Provider').findById(from._id).lean()).catalogSync.pricingHold.active).toBe(true);

    await runLockedSync(from._id); // toujours anormal : pas de seconde alerte
    expect((await admin.notices()).filter((n) => /Ventes suspendues/.test(n.title))).toHaveLength(1);

    const client = await account('client', { balance: 1_000_000 });
    expect((await buy(client, items[5])).body.code).toBe('PRICE_UPDATING');

    const manual = await api('POST', `/api/providers/${from._id}/catalog`, { as: admin, body: {} });
    expect([manual.status, manual.body.code]).toEqual([409, 'MASS_PRICE_CHANGE']);
    const confirmed = await api('POST', `/api/providers/${from._id}/catalog`, { as: admin, body: { confirmMassChange: true } });
    expect(confirmed.status).toBe(200);
    expect((await M('ProviderCatalogItem').findById(items[0]._id).lean()).sellingPrice).toBe(185_300);
    expect((await M('Provider').findById(from._id).lean()).catalogSync.pricingHold.active).toBe(false);
    expect((await buy(client, items[5])).status).toBe(201);
  });

  test('une seule synchronisation à la fois', async () => {
    const { admin, from } = await catalogOf(1);
    await M('Provider').updateOne({ _id: from._id }, { $set: { 'catalogSync.lockedUntil': new Date(Date.now() + HOUR) } });
    await expect(runLockedSync(from._id)).rejects.toMatchObject({ name: 'SyncBusy' });
    const r = await api('POST', `/api/providers/${from._id}/catalog`, { as: admin, body: {} });
    expect([r.status, r.body.code]).toEqual([409, 'SYNC_RUNNING']);
  });
});

describe('planificateur (toutes les 5 h)', () => {
  test('synchronise les fournisseurs arrivés à échéance ; échec retenté 30 min plus tard', async () => {
    const now = new Date();
    const due = await provider({ slug: 'cat-due', catalogSync: {} });
    const fresh = await provider({ slug: 'cat-fresh', catalogSync: { lastSyncAt: new Date(now.getTime() - HOUR) } });
    const broken = await provider({ slug: 'cat-broken', catalogSync: {} });
    const spy = jest.spyOn(catalog, 'syncCatalog').mockImplementation(async (id) => {
      if (String(id) === String(broken._id)) throw new Error('fournisseur injoignable');
      return { total: 0 };
    });
    try {
      const report = await runCatalogSchedulerTick({ now });
      const outcome = Object.fromEntries(report.map((r) => [r.providerId, r.outcome]));
      expect(outcome[String(due._id)]).toBe('synced');
      expect(outcome[String(broken._id)]).toBe('failed');
      expect(outcome[String(fresh._id)]).toBeUndefined();

      const brokenSync = (await M('Provider').findById(broken._id).lean()).catalogSync;
      expect(brokenSync.lastError).toMatch(/injoignable/);
      const retryIn = new Date(brokenSync.nextAutoSyncAt).getTime() - Date.now();
      expect(retryIn).toBeGreaterThan(25 * 60 * 1000);
      expect(retryIn).toBeLessThan(35 * 60 * 1000);
      expect(brokenSync.lockedUntil).toBeNull();

      spy.mockClear();
      await runCatalogSchedulerTick({ now }); // rien n'est encore dû
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
