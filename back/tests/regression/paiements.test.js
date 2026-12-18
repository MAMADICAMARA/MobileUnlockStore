'use strict';
// Paiements en ligne : fausses confirmations, conversion, frais, et paiements reçus mais non crédités.

const crypto = require('crypto');
const { runPaymentCatchUp } = require('../../services/payment/catchUp');
const { api, M, account, gsm, gsmpayme, openPayments, later, settle, SIGNING_KEY } = require('../helpers/shop')();

let client;
let admin;
let service;

const start = (amount = 30) => api('POST', '/api/payments/initiate', { as: client, body: { providerId: String(service._id), amount } });
const sign = (text) => crypto.createHmac('sha256', SIGNING_KEY).update(text).digest('hex');
/** Confirmation telle que GsmPayme l'envoie : signature du texte exact, sans « sig ». */
const confirm = (inner, signature = sign(`{${inner}}`)) => api('POST', '/api/payments/webhook/gsmpayme', {
  body: { action: 'mark_paid', data: `{${inner},"sig":"${signature}"}` },
});
const paid = (ref, amount) => confirm(`"invoice_id":"${ref}","amount":${amount}`);
const transaction = (ref) => M('PaymentTransaction').findOne({ internalRef: ref }).lean();
const oldPayment = (internalRef) => M('PaymentTransaction').create({
  userId: client.id, providerId: service._id, amount: 30, amountInProviderCurrency: 30, currency: 'USDT', internalRef,
  amountRequested: 30, amountCharged: 30, amountCredited: 30,
});

beforeEach(async () => {
  [client, admin, service] = [await account(), await account('admin'), await gsmpayme()];
  await openPayments();
});

describe('Une fausse confirmation n\'arrête rien et ne crédite rien', () => {
  test.each(['', '00', 'zz', 'a'.repeat(63), 'a'.repeat(64), 'a'.repeat(200)])('signature « %s »', async (signature) => {
    const { body } = await start();
    expect((await confirm(`"invoice_id":"${body.internalRef}","amount":30.45`, signature)).status).toBe(401);
    expect(await client.balance()).toBe(0);
  });

  test('secret non configuré : refusée, même signée avec un secret vide', async () => {
    const { body } = await start();
    await M('PaymentProvider').updateOne({ _id: service._id }, { $set: { 'apiKeys.webhookSecret': '' } });
    const inner = `"invoice_id":"${body.internalRef}","amount":30.45`;
    expect((await confirm(inner, crypto.createHmac('sha256', '').update(`{${inner}}`).digest('hex'))).status).toBe(401);
  });

  test('corps inattendu : 401 ou 404, jamais une panne', async () => {
    for (const body of [{}, { data: 5 }, { action: 'mark_paid', data: 'null' }, { action: 'mark_paid', data: '{"sig":{"a":1}}' }]) {
      expect((await api('POST', '/api/payments/webhook/gsmpayme', { body })).status).toBe(401);
    }
    expect((await api('POST', '/api/payments/webhook/inconnu', { body: {} })).status).toBe(404);
  });
});

describe('Conversion et frais', () => {
  test('30 USDT à 10 000 FG : facturé 30,45, crédité 300 000 FG, une seule fois', async () => {
    const { body } = await start();
    expect(gsm.calls[0].body.get('amount')).toBe('30.45');
    const answers = await Promise.all([1, 2, 3].map(() => paid(body.internalRef, '30.45')));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await client.balance()).toBe(300000);
    expect(await M('BalanceMovement').findOne({ userId: client.id }).lean()).toMatchObject({ type: 'payment', amount: 300000, paymentRef: body.internalRef });
  });

  test('taux non réglé : refusé avant d\'être encaissé', async () => {
    await M('PaymentProvider').updateOne({ _id: service._id }, { $set: { 'limits.exchangeRateToProviderCurrency': 1 } });
    expect((await start()).status).toBe(400);
    expect(gsm.calls).toHaveLength(0);
  });

  test('changer le taux ensuite ne change pas un paiement déjà lancé', async () => {
    const { body } = await start();
    await M('PaymentProvider').updateOne({ _id: service._id }, { $set: { 'limits.exchangeRateToProviderCurrency': 5000 } });
    await paid(body.internalRef, '30.45');
    expect(await client.balance()).toBe(300000);
  });

  test('ancien paiement sans taux enregistré : converti au taux du service', async () => {
    await oldPayment('TX-ANCIEN');
    await paid('TX-ANCIEN', 30);
    expect(await client.balance()).toBe(300000);
  });

  test('1 USDT de moins que prévu n\'est pas toléré', async () => {
    const { body } = await start(10);
    await paid(body.internalRef, '9.15');
    expect(await client.balance()).toBe(0);
  });
});

describe('Un paiement reçu finit crédité ou signalé, jamais oublié', () => {
  test('payé après l\'expiration : crédité', async () => {
    const { body } = await start();
    gsm.state = 'expired';
    expect((await api('GET', `/api/payments/status/${body.internalRef}`, { as: client })).body.data.status).toBe('failed');
    await paid(body.internalRef, '30.45');
    expect(await client.balance()).toBe(300000);
    expect((await transaction(body.internalRef)).status).toBe('completed');
  });

  test('panne chez nous : 500, pour que la confirmation soit renvoyée ; puis un seul crédit', async () => {
    const { body } = await start();
    jest.spyOn(M('PaymentTransaction'), 'findOneAndUpdate').mockImplementationOnce(() => ({ lean: () => Promise.reject(new Error('base coupée')) }));
    expect((await paid(body.internalRef, '30.45')).status).toBe(500);
    expect((await paid(body.internalRef, '30.45')).status).toBe(200);
    expect(await client.balance()).toBe(300000);
    expect((await transaction(body.internalRef)).credited).toBe(true);
  });

  test('montant différent : une seule alerte, puis décision de l\'admin', async () => {
    const { body } = await start();
    await paid(body.internalRef, '20');
    await paid(body.internalRef, '20');
    expect((await admin.notices()).filter((notice) => notice.title === 'Paiement à vérifier')).toHaveLength(1);

    const list = await api('GET', '/api/payments/transactions?review=1', { as: admin });
    expect(list.body).toMatchObject({ toReview: 1, data: [{ internalRef: body.internalRef }] });
    const decide = () => api('PATCH', `/api/payments/transactions/${list.body.data[0]._id}/review`, { as: admin, body: { credit: true } });
    expect((await decide()).status).toBe(200);
    expect((await decide()).status).toBe(409);
    expect(await client.balance()).toBe(300000);
  });

  test('texte signé façon PHP (« 30.450 », « \\/ », accents échappés) : accepté', async () => {
    const { body } = await start();
    expect((await confirm(`"invoice_id":"${body.internalRef}","amount":30.450,"note":"pay\\u00e9 \\/ ok"`)).status).toBe(200);
    expect(await client.balance()).toBe(300000);
  });

  test('confirmation jamais reçue : retrouvée par la tâche de rattrapage, une seule fois', async () => {
    const { body } = await start();
    Object.assign(gsm, { state: 'paid', amount: 30.45 });
    expect(await runPaymentCatchUp()).toBe(0); // pas encore l'heure
    await runPaymentCatchUp({ now: later(3) });
    await runPaymentCatchUp({ now: later(60) });
    expect(await client.balance()).toBe(300000);
    expect((await transaction(body.internalRef)).autoCheck).toBe(false);
  });

  test('le rattrapage ignore l\'historique antérieur ; un service muet ne change rien', async () => {
    await oldPayment('TX-VIEUX');
    expect(await runPaymentCatchUp({ now: later(600) })).toBe(0);
    const { body } = await start();
    gsm.down = true;
    await runPaymentCatchUp({ now: later(3) });
    expect((await transaction(body.internalRef)).status).toBe('pending');
  });

  test('le service ne répond pas au lancement : message clair, rien en attente', async () => {
    gsm.down = true;
    expect((await start()).status).toBe(502);
    expect(await M('PaymentTransaction').countDocuments({ status: 'pending' })).toBe(0);
  });
});

test('« Tester la connexion » ne crée aucune facture', async () => {
  const r = await api('POST', `/api/payments/providers/${service._id}/test`, { as: admin });
  expect(r.body.success).toBe(true);
  expect(gsm.calls.some((call) => call.url.includes('payment_create'))).toBe(false);
});

describe('Ni donnée interne, ni réglage inattendu', () => {
  test('le client ne voit que ses paiements, sans les réponses du service', async () => {
    const { body } = await start();
    const mine = (await api('GET', `/api/payments/status/${body.internalRef}`, { as: client })).body.data;
    const listed = (await api('GET', '/api/payments/my-transactions', { as: client })).body.data[0];
    for (const tx of [mine, listed]) {
      for (const field of ['providerResponse', 'webhookData', 'userId', 'reviewMessage', 'autoCheck', 'providerRef']) expect(tx).not.toHaveProperty(field);
    }
    expect((await api('GET', `/api/payments/status/${body.internalRef}`, { as: await account() })).status).toBe(404);
    expect((await api('GET', '/api/payments/settings')).body.data).not.toHaveProperty('updatedBy');
  });

  test('réglage d\'un service : champs inconnus ignorés, valeurs impossibles refusées, clés jamais rendues', async () => {
    const put = (body) => api('PUT', `/api/payments/providers/${service._id}`, { as: admin, body });
    const saved = await put({ slug: 'autre', stats: { totalAmount: 9 }, logoUrl: '' });
    expect(saved.status).toBe(200);
    expect(saved.body.data.apiKeys).toEqual({ hasKey1: true, hasKey2: false, hasKey3: false, hasKey4: false, hasWebhookSecret: true });
    expect(await M('PaymentProvider').findById(service._id).lean()).toMatchObject({ slug: 'gsmpayme', stats: { totalAmount: 0 } });

    const impossible = [
      { limits: { minAmount: -1 } }, { limits: { minAmount: 50, maxAmount: 20 } }, { limits: { exchangeRateToProviderCurrency: 1 } },
      { config: { returnUrl: 'javascript:alert(1)' } }, { apiKeys: { key1: { $ne: 1 } } }, { fees: 3 }, { isActive: 'oui' },
    ];
    for (const body of impossible) expect((await put(body)).status).toBe(400);
  });
});

test('le client est prévenu par e-mail du montant crédité, en FG', async () => {
  const { body } = await start();
  await paid(body.internalRef, '30.45');
  await settle();
  expect(client.mails().some((mail) => /300.000/.test(mail.html))).toBe(true);
});
