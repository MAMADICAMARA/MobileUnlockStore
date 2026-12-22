'use strict';
// Page Récapitulatif (cahier des charges §5–§7, §10 : T05–T11).

const openShop = require('../helpers/shop');
const { allocateMicro, apportion, MICRO } = require('../../services/finance/charges');
const { coverageOf, NOT_COMPUTABLE } = require('../../services/finance/recap');
const { resolvePeriod, buckets } = require('../../services/finance/period');

const { api, M, account } = openShop();

const D = (s) => new Date(`${s}T00:00:00.000Z`);
const gnf = (micro) => Number((micro + MICRO / 2n) / MICRO);
const recap = (admin, query) => api('GET', `/api/admin/recap?${new URLSearchParams(query)}`, { as: admin });
const march = { preset: 'custom', from: '2026-03-01', to: '2026-03-31' };

/** Commande terminée avec son instantané financier (contribution = prix − coût majoré). */
async function order(user, { status = 'Terminé', completedAt = D('2026-03-15'), amount = 180_000, markedCost = 162_750, financial = true, providerId = null } = {}) {
  return M('Order').create({
    userId: user.user._id, serviceDetails: { name: 'Article', price: amount, category: 'Server' }, amount, quantity: 1, status, completedAt, providerId,
    ...(financial ? { financial: {
      sourcePrice: 15.5, sourceCurrency: 'USDT', rateGnf: 10_000, rates: { USD: 10_000, USDT: 10_000 }, convertedGnf: 155_000, markupBps: 500,
      markupGnf: 7_750, markedCostGnf: markedCost, sellingPriceGnf: amount, quantity: 1, markedCostTotalGnf: markedCost, amountGnf: amount,
      estimatedProfitGnf: amount - markedCost, clientFeesGnf: 0, recordedAt: completedAt,
    } } : {}),
  });
}

const charge = (admin, body) => api('POST', '/api/admin/expenses', { as: admin, body });
const render = { label: 'Render — IP fixe', category: 'hosting', kind: 'recurring', amount: 250_000, currency: 'GNF', frequency: 'monthly', startDate: '2026-01-01' };
const gsmpayme = { label: 'GSMPayme', category: 'subscription', kind: 'recurring', amount: 20, currency: 'USD', frequency: 'quarterly', startDate: '2026-01-01' };
const lengopay = { label: 'Activation API LengoPay', category: 'activation', kind: 'one_off', amount: 500_000, currency: 'GNF', startDate: '2026-03-10', status: 'paid' };

describe('règle d’imputation (calcul pur)', () => {
  test('T09 : Render 250 000 + GSMPayme 20 USD/trimestre → ≈ 316 667 GNF sur un mois civil', () => {
    const r = { kind: 'recurring', frequency: 'monthly', amountGnf: 250_000, startDate: D('2026-01-01') };
    const g = { kind: 'recurring', frequency: 'quarterly', amountGnf: 200_000, startDate: D('2026-01-01') };
    expect(gnf(allocateMicro(r, D('2026-03-01'), D('2026-04-01')))).toBe(250_000);
    expect(gnf(allocateMicro(g, D('2026-03-01'), D('2026-04-01')))).toBe(66_667);
    expect(gnf(allocateMicro(r, D('2026-03-01'), D('2026-04-01')) + allocateMicro(g, D('2026-03-01'), D('2026-04-01')))).toBe(316_667);
    expect(gnf(allocateMicro(r, D('2026-03-01'), D('2026-03-16')))).toBe(120_968); // 15 jours sur 31
  });

  test('T10 : activation 500 000 comptée une seule fois ; amortie : 6 × 83 333, jamais les deux', () => {
    const once = { kind: 'one_off', amountGnf: 500_000, startDate: D('2026-03-10') };
    expect(gnf(allocateMicro(once, D('2026-03-01'), D('2026-04-01')))).toBe(500_000);
    expect(gnf(allocateMicro(once, D('2026-01-01'), D('2027-01-01')))).toBe(500_000);
    expect(gnf(allocateMicro(once, D('2026-04-01'), D('2026-05-01')))).toBe(0);
    const amortized = { ...once, amortizationMonths: 6 };
    expect(gnf(allocateMicro(amortized, D('2026-03-01'), D('2026-04-01')))).toBe(83_333);
    expect(gnf(allocateMicro(amortized, D('2026-01-01'), D('2027-01-01')))).toBe(500_000);
    expect(gnf(allocateMicro(amortized, D('2026-09-01'), D('2026-10-01')))).toBe(0);
  });

  test('arrondis répartis : la somme des lignes est toujours le total arrondi', () => {
    const parts = [333_333_333n, 333_333_333n, 333_333_334n]; // 333,33 × 3 = 1 000
    expect(apportion(parts)).toEqual([333, 333, 334]);
    expect(apportion([]).length).toBe(0);
  });

  test('§6 : 316 667 de charges, contribution moyenne 17 870 → 18 commandes ; sans contribution → non calculable', () => {
    expect(coverageOf({ gross: 17_870 * 3, completed: 3, charges: 316_667 })).toMatchObject({ computable: true, estimatedOrders: 18, remainingOrders: 15, averageContribution: 17_870 });
    expect(coverageOf({ gross: 0, completed: 0, charges: 316_667 })).toMatchObject({ computable: false, estimatedOrders: null, message: NOT_COMPUTABLE });
    expect(coverageOf({ gross: -500, completed: 2, charges: 316_667 }).computable).toBe(false);
    expect(coverageOf({ gross: 1_000_000, completed: 30, charges: 316_667 }).remainingOrders).toBe(0);
  });

  test('périodes et intervalles du graphique', () => {
    const now = D('2026-03-15');
    expect(resolvePeriod({ preset: 'month' }, now)).toMatchObject({ from: D('2026-03-01'), to: D('2026-04-01'), granularity: 'day' });
    expect(resolvePeriod({ preset: 'prev_month' }, now)).toMatchObject({ from: D('2026-02-01'), to: D('2026-03-01') });
    expect(resolvePeriod({ preset: '30d' }, now)).toMatchObject({ from: D('2026-02-14'), to: D('2026-03-16') });
    expect(resolvePeriod({ preset: 'year' }, now)).toMatchObject({ from: D('2026-01-01'), to: D('2027-01-01'), granularity: 'month' });
    expect(() => resolvePeriod({ preset: 'custom', from: '2026-02-30', to: '2026-03-01' })).toThrow(/Dates invalides/);
    expect(() => resolvePeriod({ preset: 'custom', from: '2026-03-10', to: '2026-03-01' })).toThrow(/fin/);
    expect(buckets({ from: D('2026-03-01'), to: D('2026-04-01'), granularity: 'week' })[0]).toMatchObject({ from: D('2026-03-01'), to: D('2026-03-02') }); // 1er mars 2026 = dimanche
  });
});

describe('Récapitulatif de bout en bout', () => {
  test('T07 : seules les commandes terminées comptent ; sans instantané : à part, hors bénéfice', async () => {
    const admin = await account('admin');
    const client = await account('client');
    for (const status of ['Terminé', 'En cours', 'Échoué', 'Annulé', 'Remboursé', 'Rejeté']) await order(client, { status });
    await order(client, { financial: false, amount: 50_000 });
    await order(client, { completedAt: D('2026-04-02') }); // hors période

    const { body } = await recap(admin, march);
    expect(body.data.cards).toMatchObject({ completedOrders: 2, reliableOrders: 1, revenueGnf: 230_000, grossGnf: 17_250, markedCostGnf: 162_750 });
    expect(body.data.incomplete).toEqual({ orders: 1, revenueGnf: 50_000 });
    expect(body.data.orders.list.find((o) => !o.complete).grossGnf).toBeNull();
  });

  test('T08 : aucune commande terminée → pas de division par zéro, objectif non calculable', async () => {
    const admin = await account('admin');
    await charge(admin, render);
    const { body } = await recap(admin, march);
    expect(body.data.cards.coverage).toMatchObject({ computable: false, charges: 250_000, message: NOT_COMPUTABLE });
    expect(body.data.cards.netGnf).toBe(-250_000);
  });

  test('T09–T11 : charges, activation et retrait comptés une fois ; objectif de 18 commandes', async () => {
    const admin = await account('admin');
    const client = await account('client');
    expect((await charge(admin, render)).status).toBe(201);
    const g = await charge(admin, gsmpayme);
    expect(g.body.data).toMatchObject({ amountGnf: 200_000, rateGnf: 10_000 });
    for (let i = 0; i < 3; i++) await order(client, { amount: 180_620, markedCost: 162_750 }); // contribution 17 870
    const w = await api('POST', '/api/admin/withdrawals', { as: admin, body: { date: '2026-03-20', amountGnf: 1_000_000, feeRatePercent: 2 } });
    expect(w.body.data).toMatchObject({ feeRateBps: 200, feeGnf: 20_000 });

    let { body } = await recap(admin, march);
    expect(body.data.cards).toMatchObject({ fixedGnf: 316_667, oneOffGnf: 0, chargesGnf: 316_667, variableGnf: 20_000, grossGnf: 53_610 });
    expect(body.data.cards.coverage).toMatchObject({ estimatedOrders: 18, remainingOrders: 15 });
    expect(body.data.cards.netGnf).toBe(53_610 - 316_667 - 20_000);

    await charge(admin, lengopay);
    ({ body } = await recap(admin, march));
    expect(body.data.cards).toMatchObject({ oneOffGnf: 500_000, oneOffPaidGnf: 500_000, chargesGnf: 816_667 });
    expect(body.data.activations[0]).toMatchObject({ amountGnf: 500_000, inPeriodGnf: 500_000 });
    ({ body } = await recap(admin, { preset: 'custom', from: '2026-04-01', to: '2026-04-30' }));
    expect(body.data.cards.oneOffGnf).toBe(0);
  });

  test('activation amortie sur 6 mois : 83 333 par mois, provision et reste affichés', async () => {
    const admin = await account('admin');
    await charge(admin, { ...lengopay, amortizationMonths: 6 });
    const { body } = await recap(admin, march);
    expect(body.data.cards.oneOffGnf).toBe(83_333);
    expect(body.data.activations[0]).toMatchObject({ monthlyProvisionGnf: 83_333, amortizationMonths: 6 });
    const year = await recap(admin, { preset: 'custom', from: '2026-01-01', to: '2026-12-31' });
    expect(year.body.data.cards.oneOffGnf).toBe(500_000);
  });

  test('graphique = cartes : mêmes règles, arrondis répartis', async () => {
    const admin = await account('admin');
    const client = await account('client');
    await charge(admin, render);
    await charge(admin, gsmpayme);
    await order(client, { completedAt: D('2026-03-03') });
    await order(client, { completedAt: D('2026-03-28') });
    for (const granularity of ['day', 'week', 'month']) {
      const { body } = await recap(admin, { ...march, granularity });
      const total = (key) => body.data.series.reduce((s, p) => s + p[key], 0);
      expect([granularity, total('chargesGnf'), total('grossGnf')]).toEqual([granularity, body.data.cards.chargesGnf, body.data.cards.grossGnf]);
      expect(body.data.series.at(-1).cumulativeNetGnf).toBe(body.data.cards.netGnf);
      expect(body.data.expenses.reduce((s, e) => s + e.allocatedGnf, 0)).toBe(body.data.cards.fixedGnf);
    }
  });
});

describe('gestion des charges : historique conservé', () => {
  test('nouveau montant d’une charge récurrente : nouvelle version, le passé garde l’ancien montant', async () => {
    const admin = await account('admin');
    const { body: created } = await charge(admin, render);
    const r = await api('PUT', `/api/admin/expenses/${created.data._id}`, { as: admin, body: { amount: 300_000, effectiveFrom: '2026-04-01', reason: 'Nouveau tarif Render' } });
    expect(r.status).toBe(200);
    expect(r.body.data.replaced.endDate).toBe('2026-04-01T00:00:00.000Z');
    expect((await recap(admin, march)).body.data.cards.fixedGnf).toBe(250_000);
    expect((await recap(admin, { preset: 'custom', from: '2026-04-01', to: '2026-04-30' })).body.data.cards.fixedGnf).toBe(300_000);
    expect(await M('Expense').countDocuments()).toBe(2);
  });

  test('désactivation : ne compte plus à partir de la date de fin ; correction : motif obligatoire ; suppression impossible', async () => {
    const admin = await account('admin');
    const { body: rec } = await charge(admin, render);
    await api('POST', `/api/admin/expenses/${rec.data._id}/deactivate`, { as: admin, body: { endDate: '2026-03-16', reason: 'Migration' } });
    expect((await recap(admin, march)).body.data.cards.fixedGnf).toBe(120_968);
    expect((await recap(admin, { preset: 'custom', from: '2026-04-01', to: '2026-04-30' })).body.data.cards.fixedGnf).toBe(0);

    const { body: once } = await charge(admin, lengopay);
    expect((await api('PUT', `/api/admin/expenses/${once.data._id}`, { as: admin, body: { amount: 450_000 } })).body.code).toBe('REASON_REQUIRED');
    const fixed = await api('PUT', `/api/admin/expenses/${once.data._id}`, { as: admin, body: { amount: 450_000, reason: 'Erreur de saisie' } });
    expect(fixed.body.data.expense.history.at(-1)).toMatchObject({ action: 'update', reason: 'Erreur de saisie', before: { amountGnf: 500_000 }, after: { amountGnf: 450_000 } });
    expect((await api('POST', `/api/admin/expenses/${once.data._id}/deactivate`, { as: admin, body: {} })).body.code).toBe('REASON_REQUIRED');
    await api('POST', `/api/admin/expenses/${once.data._id}/deactivate`, { as: admin, body: { reason: 'Doublon' } });
    expect((await recap(admin, march)).body.data.cards.oneOffGnf).toBe(0);
    await expect(M('Expense').deleteOne({ _id: once.data._id })).rejects.toThrow(/ne se supprime pas/);
  });

  test('saisies invalides refusées', async () => {
    const admin = await account('admin');
    for (const body of [
      { ...render, amount: 0 }, { ...render, amount: -5 }, { ...render, frequency: 'weekly' }, { ...render, startDate: '2026-02-30' },
      { ...render, currency: 'EUR' }, { ...lengopay, amortizationMonths: 1 }, { ...render, label: '' }, { ...render, kind: 'autre' },
    ]) expect((await charge(admin, body)).status).toBe(400);
    for (const body of [{ date: '2026-03-01', amountGnf: 1000 }, { date: '2026-03-01', amountGnf: 1000, feeRatePercent: 11 }, { date: 'x', amountGnf: 1000, feeGnf: 10 }]) {
      expect((await api('POST', '/api/admin/withdrawals', { as: admin, body })).status).toBe(400);
    }
    expect((await recap(admin, { preset: 'custom', from: '2026-03-10', to: '2026-03-01' })).status).toBe(400);
  });

  test('retrait annulé (avec motif) : n’est plus compté', async () => {
    const admin = await account('admin');
    const { body } = await api('POST', '/api/admin/withdrawals', { as: admin, body: { date: '2026-03-20', amountGnf: 1_000_000, feeGnf: 20_000 } });
    expect((await recap(admin, march)).body.data.cards.variableGnf).toBe(20_000);
    expect((await api('POST', `/api/admin/withdrawals/${body.data._id}/void`, { as: admin, body: {} })).body.code).toBe('REASON_REQUIRED');
    await api('POST', `/api/admin/withdrawals/${body.data._id}/void`, { as: admin, body: { reason: 'Saisie en double' } });
    expect((await recap(admin, march)).body.data.cards.variableGnf).toBe(0);
  });
});

describe('accès réservé aux administrateurs (T05, T06)', () => {
  test('client, employé et visiteur : 403 / 401, aucune donnée financière', async () => {
    const admin = await account('admin');
    const { body: exp } = await charge(admin, render);
    const client = await account('client');
    const employee = await account('utilisateur-employer');
    const calls = [
      ['GET', '/api/admin/recap?preset=month'], ['GET', '/api/admin/expenses'], ['POST', '/api/admin/expenses', render],
      ['PUT', `/api/admin/expenses/${exp.data._id}`, { amount: 1 }], ['POST', `/api/admin/expenses/${exp.data._id}/deactivate`, {}],
      ['GET', '/api/admin/withdrawals'], ['POST', '/api/admin/withdrawals', { date: '2026-03-01', amountGnf: 1000, feeGnf: 10 }],
    ];
    for (const [method, url, body] of calls) {
      for (const [who, status] of [[client, 403], [employee, 403], [null, 401]]) {
        const r = await api(method, url, { as: who || undefined, body });
        expect([url, r.status]).toEqual([url, status]);
        expect(JSON.stringify(r.body)).not.toMatch(/250000|amountGnf|grossGnf|Render/);
      }
    }
    expect(await M('Expense').countDocuments()).toBe(1);
    expect(await M('Withdrawal').countDocuments()).toBe(0);
  });
});
