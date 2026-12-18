'use strict';
// Argent des clients : chaque règle a déjà été enfreinte une fois ; ces tests l'empêchent de revenir.

const wallet = require('../../services/wallet');
const { runWalletRecovery } = require('../../services/walletRecovery');
const { api, M, account, provider, product, buy, tick, later, settle, purchases, sentFields, supplier } = require('../helpers/shop')();

const PRICE = 11000;
const setStatus = (admin, id, status, extra = {}) => api('PUT', `/api/admin/orders/${id}/status`, { as: admin, body: { status, ...extra } });
const refund = (admin, id) => api('POST', `/api/provider-orders/${id}/refund`, { as: admin, body: { reason: 'Produit indisponible' } });

async function ordered(extra = {}) {
  const [admin, client, from] = [await account('admin'), await account('client', { balance: 100000 }), await provider(extra)];
  const r = await buy(client, await product(from));
  expect(r.status).toBe(201);
  return { admin, client, from, id: r.body.data._id };
}

describe('La quantité facturée est celle envoyée au fournisseur', () => {
  test.each([
    [{ quantity: 5, data: { username: 'x', Quantity: '500' } }],
    [{ data: { username: 'x', qty: 5, Quantity: '500' } }],
    [{ data: { username: 'x', Quantity: '100.5' } }],
    [{ data: { username: 'x', Quantity: '100abc' } }],
    [{ data: { username: 'x', Quantity: '-100' } }],
    [{ data: { username: 'x', Quantity: '1e2' } }],
    [{ quantity: 1.5 }],
    [{ quantity: { $gt: 0 } }],
  ])('refusée sans débit : %j', async (order) => {
    const client = await account('client', { balance: 1e6 });
    expect((await buy(client, await product(await provider()), order)).status).toBe(400);
    expect(await client.balance()).toBe(1e6);
  });

  test('7 unités : 7 payées, 7 envoyées ; sans quantité : 1 et 1', async () => {
    const client = await account('client', { balance: 1e6 });
    const item = await product(await provider());
    await buy(client, item, { quantity: 7, data: { username: 'x', Quantity: '7' } });
    await tick();
    expect(await client.balance()).toBe(1e6 - 7 * PRICE);
    expect(Number(sentFields().Quantity)).toBe(7);

    await buy(client, item);
    await tick();
    expect(await client.balance()).toBe(1e6 - 8 * PRICE);
    expect(Number(sentFields().Quantity)).toBe(1);
  });
});

describe('Un seul remboursement par commande, quel que soit le chemin', () => {
  test('annulée et remboursée par toutes les routes en même temps : un seul crédit', async () => {
    const { admin, client, id } = await ordered();
    await Promise.all([
      setStatus(admin, id, 'Annulé'),
      refund(admin, id),
      api('PUT', `/api/orders/admin/${id}`, { as: admin, body: { status: 'Annulé' } }),
      refund(admin, id),
    ]);
    await refund(admin, id);
    expect(await client.balance()).toBe(100000);
    expect(await M('BalanceMovement').countDocuments({ orderId: id, type: /^refund_/ })).toBe(1);
  });

  test('la route /api/orders/admin/:id rembourse aussi', async () => {
    const { admin, client, id } = await ordered();
    expect((await api('PUT', `/api/orders/admin/${id}`, { as: admin, body: { status: 'Annulé' } })).status).toBe(200);
    expect(await client.balance()).toBe(100000);
  });

  test('une commande remboursée ne peut pas être renvoyée au fournisseur', async () => {
    const { admin, client, id } = await ordered();
    supplier.order = 'refused';
    await tick();
    expect(await client.balance()).toBe(100000);
    supplier.order = 'ok';
    const before = purchases().length;
    expect((await api('POST', `/api/provider-orders/${id}/retry`, { as: admin, body: { note: 'encore' } })).status).toBe(409);
    await tick(later(60));
    expect(purchases()).toHaveLength(before);
  });
});

describe('La décision d\'un admin arrête l\'envoi automatique', () => {
  test.each(['Annulé', 'Terminé'])('« %s » avant l\'envoi : rien n\'est acheté', async (status) => {
    const { admin, id } = await ordered();
    expect((await setStatus(admin, id, status)).status).toBe(200);
    await tick();
    await tick(later(120));
    expect(purchases()).toHaveLength(0);
  });

  test('déjà envoyée au fournisseur : une confirmation est exigée avant de rembourser', async () => {
    const { admin, client, id } = await ordered();
    await tick();
    expect(await setStatus(admin, id, 'Annulé')).toMatchObject({ status: 409, body: { code: 'CONFIRM_SENT_TO_PROVIDER' } });
    expect(await client.balance()).toBe(100000 - PRICE);
    expect((await setStatus(admin, id, 'Annulé', { confirm: true })).status).toBe(200);
    expect(await client.balance()).toBe(100000);
  });

  test('une commande terminée ne se rouvre pas', async () => {
    const { admin, id } = await ordered();
    await setStatus(admin, id, 'Terminé');
    expect((await setStatus(admin, id, 'En cours')).status).toBe(409);
  });
});

test('« remboursé » est dit au client seulement quand son solde l\'est vraiment', async () => {
  const { client } = await ordered();
  await tick();
  supplier.tracking = 'rejected';
  await tick(later(60));
  await settle();
  expect(await client.balance()).toBe(100000);
  expect(client.mails().some((mail) => /rembours/i.test(mail.html))).toBe(true);
  expect((await client.notices()).some((notice) => /recrédités/.test(notice.message))).toBe(true);
});

describe('Un envoi répété ne compte qu\'une fois', () => {
  test('commande : 3 envois simultanés puis un quatrième', async () => {
    const client = await account('client', { balance: 100000 });
    const item = await product(await provider());
    const send = () => buy(client, item, { idempotencyKey: 'commande-0001' });
    const answers = [...await Promise.all([send(), send(), send()]), await send()];
    expect(new Set(answers.map((r) => r.body.data._id)).size).toBe(1);
    expect(await client.balance()).toBe(100000 - PRICE);
    expect(await M('Order').countDocuments({ userId: client.id })).toBe(1);
  });

  test('recharge admin : même clé, un seul crédit ; même clé et autre montant, refus', async () => {
    const [admin, client] = [await account('admin'), await account()];
    const send = (amount) => api('POST', '/api/admin/recharge-balance', { as: admin, body: { email: client.email, amount, idempotencyKey: 'recharge-0001' } });
    await Promise.all([send(50000), send(50000)]);
    expect(await client.balance()).toBe(50000);
    expect((await send(70000)).status).toBe(409);
    expect(await client.balance()).toBe(50000);
  });
});

describe('Journal complet, et reprise après un arrêt du serveur', () => {
  test('la somme du journal est égale au solde', async () => {
    const [admin, client] = [await account('admin'), await account()];
    await api('POST', '/api/admin/recharge-balance', { as: admin, body: { email: client.email, amount: 50000 } });
    const item = await product(await provider());
    const first = await buy(client, item);
    await buy(client, item);
    await setStatus(admin, first.body.data._id, 'Annulé');
    const lines = await M('BalanceMovement').find({ userId: client.id }).lean();
    expect(lines.map((line) => line.type).sort()).toEqual(['purchase', 'purchase', 'recharge', 'refund_cancel']);
    expect(lines.reduce((sum, line) => sum + line.amount, 0)).toBe(await client.balance());
  });

  test('crédit interrompu avant d\'être versé : versé une fois par la reprise', async () => {
    const client = await account();
    await M('BalanceMovement').create({ userId: client.id, type: 'recharge', amount: 500, state: 'pending', idempotencyKey: 'arret:1' });
    await runWalletRecovery({ olderThanMs: -1000 });
    await runWalletRecovery({ olderThanMs: -1000 });
    expect(await client.balance()).toBe(500);
  });

  test('débité, mais commande jamais enregistrée : recrédité une fois', async () => {
    const client = await account('client', { balance: 1000 });
    await wallet.move({ key: 'order:perdue', userId: client.id, amount: -400, type: 'purchase', orderId: '65a000000000000000000001' });
    await runWalletRecovery({ olderThanMs: -1000 });
    await runWalletRecovery({ olderThanMs: -1000 });
    expect(await client.balance()).toBe(1000);
  });

  test('20 achats en même temps pour un solde de 3 : jamais de solde négatif', async () => {
    const client = await account('client', { balance: 3 * PRICE });
    const item = await product(await provider());
    const answers = await Promise.all(Array.from({ length: 20 }, () => buy(client, item)));
    expect(answers.filter((r) => r.status === 201)).toHaveLength(3);
    expect(await client.balance()).toBe(0);
  });

  test('commande refusée par la base : le client n\'est pas débité', async () => {
    const client = await account('client', { balance: 100000 });
    const item = await product(await provider());
    jest.spyOn(M('Order'), 'create').mockRejectedValueOnce(new Error('base coupée'));
    expect((await buy(client, item)).status).toBe(500);
    expect(await client.balance()).toBe(100000);
  });
});
