'use strict';
// Tarification de bout en bout : vraie application, base en mémoire (cahier des charges §4, §5.1, §10).

const openShop = require('../helpers/shop');

const { api, M, account, provider, product, buy } = openShop();

const patch = (as, item, body) => api('PATCH', `/api/providers/${item.providerId}/catalog/${item._id}`, { as, body });
const withTwoFactor = { twoFactorEnabled: true, twoFactorSecret: 'SECRET' };
const VALID_CODE = '123456'; // __mocks__/otplib.js

async function setup() {
  const admin = await account('admin', withTwoFactor);
  const from = await provider();
  const item = await product(from, { price: 15.5, currency: 'USDT', isPublished: false, sellingPrice: null });
  return { admin, from, item };
}

describe('enregistrement du prix (T01–T04)', () => {
  test('le serveur calcule et renvoie le prix de vente à partir du bénéfice', async () => {
    const { admin, item } = await setup();
    const r = await patch(admin, item, { benefitMode: 'fixed', benefitValue: 17_250, isPublished: true, publishedCategory: 'Server' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ sellingPrice: 180_000, isPublished: true });
    expect(r.body.data.pricing).toMatchObject({
      sourcePrice: 15.5, sourceCurrency: 'USDT', rateGnf: 10_000, convertedGnf: 155_000, markupGnf: 7_750,
      markedCostGnf: 162_750, benefitGnf: 17_250, estimatedProfitGnf: 17_250, origin: 'admin', computedBy: admin.id,
    });
    const log = await M('PriceChange').findOne({ catalogItemId: item._id }).lean();
    expect(log).toMatchObject({ origin: 'admin', outcome: 'repriced', after: { sellingPrice: 180_000 } });
    expect(String(log.by)).toBe(admin.id);
  });

  test('T03 : un prix de vente envoyé directement à l’API est refusé', async () => {
    const { admin, item } = await setup();
    for (const sellingPrice of [1, 100_000, 999_999]) {
      const r = await patch(admin, item, { sellingPrice });
      expect([r.status, r.body.code]).toEqual([400, 'SELLING_PRICE_COMPUTED']);
    }
    expect((await M('ProviderCatalogItem').findById(item._id).lean()).sellingPrice).toBeNull();
  });

  test('publier sans bénéfice est refusé', async () => {
    const { admin, item } = await setup();
    const r = await patch(admin, item, { isPublished: true });
    expect([r.status, r.body.code]).toEqual([400, 'BENEFIT_REQUIRED']);
  });

  test('T04 : prix fournisseur invalide ou devise inconnue → refus explicite', async () => {
    const admin = await account('admin');
    const from = await provider();
    const zero = await product(from, { price: 0, currency: 'USD', isPublished: false, sellingPrice: null });
    const euro = await product(from, { price: 5, currency: 'EUR', isPublished: false, sellingPrice: null });
    expect((await patch(admin, zero, { benefitMode: 'fixed', benefitValue: 1000 })).body.code).toBe('INVALID_SOURCE_PRICE');
    expect((await patch(admin, euro, { benefitMode: 'fixed', benefitValue: 1000 })).body.code).toBe('UNKNOWN_CURRENCY');
    expect((await patch(admin, zero, { benefitMode: 'fixed', benefitValue: -5 })).body.code).toBe('INVALID_BENEFIT');
  });

  test('aperçu : calcul officiel sans rien enregistrer', async () => {
    const { admin, item } = await setup();
    const r = await api('POST', '/api/admin/finance/pricing-preview', { as: admin, body: { catalogItemId: String(item._id), benefitMode: 'percent', benefitValue: 10 } });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ markedCostGnf: 162_750, benefitGnf: 16_275, sellingPriceGnf: 179_100 });
    expect((await M('ProviderCatalogItem').findById(item._id).lean()).sellingPrice).toBeNull();
  });
});

describe('accès réservé aux administrateurs (T05, T06)', () => {
  test('client et visiteur reçoivent 403 / 401, sans aucune donnée financière', async () => {
    const { item } = await setup();
    const client = await account('client');
    const employee = await account('utilisateur-employer');
    const ratesBefore = await M('ExchangeRate').countDocuments();
    const calls = [
      ['GET', '/api/admin/finance/status', undefined],
      ['GET', '/api/admin/finance/settings', undefined],
      ['POST', '/api/admin/finance/settings/preview', { values: {} }],
      ['POST', '/api/admin/finance/settings', { values: {}, code: VALID_CODE }],
      ['GET', '/api/admin/finance/rates', undefined],
      ['POST', '/api/admin/finance/rates', { currency: 'USD', rateGnf: 10_500, code: VALID_CODE }],
      ['POST', '/api/admin/finance/pricing-preview', { catalogItemId: String(item._id), benefitMode: 'fixed', benefitValue: 1 }],
      ['POST', '/api/admin/finance/reprice', {}],
      ['PATCH', `/api/providers/${item.providerId}/catalog/${item._id}`, { benefitMode: 'fixed', benefitValue: 1 }],
    ];
    for (const [method, url, body] of calls) {
      for (const [who, status] of [[client, 403], [employee, 403], [null, 401]]) {
        const r = await api(method, url, { as: who || undefined, body });
        expect([url, r.status]).toEqual([url, status]);
        expect(JSON.stringify(r.body)).not.toMatch(/rateGnf|markedCost|sellingPrice|10000/);
      }
    }
    expect(await M('ExchangeRate').countDocuments()).toBe(ratesBefore);
    expect(await M('FinanceSettings').countDocuments()).toBe(1);
  });
});

describe('taux de conversion', () => {
  test('valeur initiale 10 000 pour USD et USDT', async () => {
    const admin = await account('admin');
    const r = await api('GET', '/api/admin/finance/rates', { as: admin });
    expect(r.body.data.current.USD.rateGnf).toBe(10_000);
    expect(r.body.data.current.USDT.rateGnf).toBe(10_000);
  });

  test('changer un taux exige la double authentification', async () => {
    const plain = await account('admin');
    const secured = await account('admin', withTwoFactor);
    const body = { currency: 'USDT', rateGnf: 10_500 };
    expect((await api('POST', '/api/admin/finance/rates', { as: plain, body: { ...body, code: VALID_CODE } })).body.code).toBe('TWO_FACTOR_REQUIRED');
    expect((await api('POST', '/api/admin/finance/rates', { as: secured, body: { ...body, code: '000000' } })).body.code).toBe('TWO_FACTOR_INVALID');
    expect((await api('POST', '/api/admin/finance/rates', { as: secured, body: { ...body, code: VALID_CODE } })).status).toBe(201);
  });

  test('bornes et variation de plus de 10 % : refus sans confirmation explicite', async () => {
    const admin = await account('admin', withTwoFactor);
    const post = (body) => api('POST', '/api/admin/finance/rates', { as: admin, body: { currency: 'USD', code: VALID_CODE, ...body } });
    expect((await post({ rateGnf: 1_000 })).status).toBe(400);
    expect((await post({ rateGnf: 10_000.5 })).status).toBe(400);
    expect((await post({ rateGnf: 12_000 })).body.code).toBe('LARGE_CHANGE');
    expect((await post({ rateGnf: 12_000, confirmLargeChange: true })).status).toBe(201);
  });

  test('un nouveau taux recalcule les prix publiés ; T12 : les commandes passées ne changent pas', async () => {
    const { admin, item } = await setup();
    await patch(admin, item, { benefitMode: 'fixed', benefitValue: 17_250, isPublished: true, publishedCategory: 'Server' });
    const client = await account('client', { balance: 1_000_000 });
    const order = await buy(client, item);
    expect(order.status).toBe(201);
    const before = await M('Order').findById(order.body.data._id).lean();

    const r = await api('POST', '/api/admin/finance/rates', { as: admin, body: { currency: 'USDT', rateGnf: 10_500, code: VALID_CODE } });
    expect(r.body.data.repricing.repriced).toBe(1);
    // 15,50 × 10 500 = 162 750 → majoré 170 887,5 → 170 888 ; + 17 250 = 188 138 → 188 200
    expect((await M('ProviderCatalogItem').findById(item._id).lean()).sellingPrice).toBe(188_200);

    const after = await M('Order').findById(before._id).lean();
    expect([after.amount, after.serviceDetails.price]).toEqual([before.amount, before.serviceDetails.price]);
    expect(await M('ExchangeRate').countDocuments({ currency: 'USDT' })).toBe(2); // historique conservé
  });

  test('l’historique des taux ne se réécrit pas', async () => {
    const admin = await account('admin');
    await api('GET', '/api/admin/finance/rates', { as: admin });
    await expect(M('ExchangeRate').updateOne({ currency: 'USD' }, { $set: { rateGnf: 1 } })).rejects.toThrow(/ne se modifie pas/);
  });
});

describe('contrôle au moment de l’achat', () => {
  test('coût fournisseur monté sans recalcul → vente refusée, client non débité', async () => {
    const { admin, item } = await setup();
    await patch(admin, item, { benefitMode: 'fixed', benefitValue: 1_000, isPublished: true, publishedCategory: 'Server' });
    await M('ProviderCatalogItem').updateOne({ _id: item._id }, { $set: { price: 20 } }); // hausse non encore appliquée
    const client = await account('client', { balance: 1_000_000 });
    const r = await buy(client, item);
    expect([r.status, r.body.code]).toEqual([400, 'PRICE_UPDATING']);
    expect(await client.balance()).toBe(1_000_000);
  });

  test('recalcul général : ancien produit rentable gardé, ancien produit à perte dépublié et signalé', async () => {
    const admin = await account('admin');
    const from = await provider();
    const good = await product(from, { price: 10, currency: 'USD', sellingPrice: 120_000, pricing: null });
    const loss = await product(from, { price: 10, currency: 'USD', sellingPrice: 100_000, pricing: null });
    const r = await api('POST', '/api/admin/finance/reprice', { as: admin });
    expect(r.body.data).toMatchObject({ repriced: 1, blocked: 1 });
    expect(await M('ProviderCatalogItem').findById(good._id).lean()).toMatchObject({ isPublished: true, sellingPrice: 120_000, pricing: { benefitValue: 15_000 } });
    expect(await M('ProviderCatalogItem').findById(loss._id).lean()).toMatchObject({ isPublished: false, pricing: { blockedReason: 'BELOW_COST_LEGACY' } });
    expect((await admin.notices()).some((n) => /dépublié/.test(n.title))).toBe(true);
  });
});
