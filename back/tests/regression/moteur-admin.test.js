'use strict';
// Envoi aux fournisseurs et espace admin.

const { api, M, account, provider, product, buy, tick, later, settle, purchases, supplier } = require('../helpers/shop')();

let admin;
let client;
beforeEach(async () => { [admin, client] = [await account('admin'), await account('client', { balance: 1e6 })]; });

const order = async (from, extra, options) => {
  const r = await buy(client, await product(from, extra), options);
  return r.body.data._id;
};
const read = (id) => M('Order').findById(id).lean();
const alerts = async () => (await admin.notices()).length;

describe('Fournisseur en difficulté : commandes retenues et une seule alerte', () => {
  test.each([['key', 'auth_failed'], ['funds', 'insufficient_funds']])('refus « %s »', async (refusal, health) => {
    const from = await provider();
    const id = await order(from);
    const before = await alerts();
    supplier.order = refusal;
    for (const minutes of [0, 10, 20, 40]) await tick(later(minutes));
    expect((await M('Provider').findById(from._id).lean()).health.status).toBe(health);
    expect((await read(id)).status).toBe('En cours');
    expect(await client.balance()).toBe(1e6 - 11000);
    expect(await alerts() - before).toBe(1);

    supplier.order = 'ok';
    await api('POST', `/api/providers/${from._id}/test`, { as: admin });
    await tick(later(60));
    expect((await read(id)).providerState).toBe('submitted');
  });

  test('suivi refusé pendant une minute : une alerte, pas une toutes les 10 secondes', async () => {
    await order(await provider());
    await tick();
    const before = await alerts();
    supplier.tracking = 'key';
    for (let i = 0; i < 6; i += 1) await tick(new Date(later(2).getTime() + i * 10_000));
    expect(await alerts() - before).toBeLessThanOrEqual(1);
  });

  test('fournisseur sans envoi automatique : l\'admin est prévenu, rien n\'est envoyé', async () => {
    const before = await alerts();
    const id = await order(await provider({ automationEnabled: false }));
    await tick();
    await tick(later(60));
    expect((await read(id)).providerState).toBe('manual');
    expect(purchases()).toHaveLength(0);
    expect(await alerts() - before).toBeGreaterThanOrEqual(1);
  });

  test('commande attendant un rappel du fournisseur : relue aussi', async () => {
    const id = await order(await provider());
    await M('Order').updateOne({ _id: id }, { $set: { providerState: 'submitted', providerWorkflow: 'callback', providerOrderUuid: 'U1', providerNextActionAt: new Date(0) } });
    supplier.calls.length = 0;
    await tick(later(24 * 60));
    expect(supplier.calls.some((call) => call.url.startsWith('/order?'))).toBe(true);
  });
});

test('livraison automatique d\'un produit à durée : la licence est créée', async () => {
  const id = await order(await provider(), { licenseDuration: { years: 0, months: 3, days: 0, hours: 0 } });
  await tick();
  supplier.tracking = 'success';
  await tick(later(60));
  await settle();
  expect((await read(id)).status).toBe('Terminé');
  expect(await M('License').countDocuments({ user: client.id })).toBe(1);
  expect((await api('GET', '/api/admin/licenses', { as: admin })).body.data).toHaveLength(1);
});

describe('Saisie du client', () => {
  test('un champ que le produit ne déclare pas est refusé, jamais perdu en silence', async () => {
    const r = await buy(client, await product(await provider(), { fields: [] }), { data: { username: 'mon-compte' } });
    expect(r.status).toBe(400);
    expect(await client.balance()).toBe(1e6);
  });

  test('un mot de passe est chiffré en base et masqué dans les réponses', async () => {
    const from = await provider();
    const item = await product(from, { fields: [{ name: 'EMAIL', label: 'Email', required: true }, { name: 'PASSWORD', label: 'Password', required: true }] });
    const r = await buy(client, item, { data: { EMAIL: 'a@b.c', PASSWORD: 'motdepasse-client' } });
    expect(r.status).toBe(201);
    expect(JSON.stringify(await read(r.body.data._id))).not.toContain('motdepasse-client');
    expect(JSON.stringify(r.body)).not.toContain('motdepasse-client');
    await tick();
    expect(JSON.stringify(purchases()[0].body)).toContain('motdepasse-client'); // le fournisseur, lui, le reçoit
  });

  test('la commande garde la catégorie de vente', async () => {
    const id = await order(await provider(), { publishedCategory: 'Credit' });
    expect((await read(id)).serviceDetails.category).toBe('Credit');
  });
});

describe('Espace admin', () => {
  test('un service garde sa durée de licence et sa traduction', async () => {
    const body = { name: 'Avec durée', price: 1000, category: 'Rental', description: 'x', licenseDuration: { months: 3 }, translations: { en: { name: 'With duration' } } };
    const created = await api('POST', '/api/admin/services', { as: admin, body });
    expect(created.status).toBe(201);
    const id = (created.body.data || created.body)._id;
    await api('PUT', `/api/admin/services/${id}`, { as: admin, body: { licenseDuration: { years: 1, months: 0 } } });
    expect(await M('Service').findById(id).lean()).toMatchObject({ licenseDuration: { years: 1, months: 0 }, translations: { en: { name: 'With duration' } } });
  });

  test('commandes : chiffres et filtres portent sur toutes les pages', async () => {
    const from = await provider();
    for (let i = 0; i < 3; i += 1) await order(from);
    const last = await order(from, { name: 'Produit rare' });
    await api('PUT', `/api/admin/orders/${last}/status`, { as: admin, body: { status: 'Terminé' } });
    const page = (await api('GET', '/api/admin/orders?page=1&limit=2', { as: admin })).body;
    expect(page.stats).toMatchObject({ total: 4, completed: 1, revenue: 11000 });
    expect((await api('GET', '/api/admin/orders?search=rare&limit=2', { as: admin })).body.data).toHaveLength(1);
    expect((await api('GET', `/api/admin/orders?userId=${client.id}&status=${encodeURIComponent('Terminé')}`, { as: admin })).body.data).toHaveLength(1);
  });

  test('utilisateurs : le nombre de commandes est exact', async () => {
    const from = await provider();
    await order(from);
    await order(from);
    const { data } = (await api('GET', `/api/admin/users?search=${client.email}`, { as: admin })).body;
    expect(data[0]).toMatchObject({ email: client.email, ordersCount: 2 });
  });

  test('support : le client écrit, l\'admin répond, le client lit puis répond', async () => {
    await api('POST', '/api/support/tickets', { as: client, body: { subject: 'Commande bloquée', message: 'Bonjour, ma commande est bloquée.' } });
    const [ticket] = (await api('GET', '/api/admin/tickets', { as: admin })).body.data;
    expect((await api('POST', `/api/admin/tickets/${ticket._id}/messages`, { as: admin, body: { message: 'Nous regardons.' } })).status).toBeLessThan(300);
    expect(JSON.stringify((await api('GET', `/api/support/tickets/${ticket._id}`, { as: client })).body)).toContain('Nous regardons.');
    expect((await api('POST', `/api/support/tickets/${ticket._id}/messages`, { as: client, body: { message: 'Merci !' } })).status).toBeLessThan(300);
    expect((await api('GET', `/api/support/tickets/${ticket._id}`, { as: await account() })).status).toBe(404);
    expect((await client.notices()).length).toBeGreaterThan(0);
  });

  test('un service arrêté n\'apparaît nulle part côté public', async () => {
    await M('Service').create({ name: 'Service arrêté', price: 1, category: 'IMEI', description: 'x', active: false });
    for (const url of ['/api/services', '/api/services/popular', '/api/services/recent', '/api/catalog/public']) {
      const r = await api('GET', url);
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain('Service arrêté');
    }
  });

  test('le catalogue public ne dit pas quel fournisseur, quel coût ni quelle référence', async () => {
    await product(await provider(), { price: 4242 });
    const text = JSON.stringify((await api('GET', '/api/catalog/public')).body);
    expect(text).toContain('Article');
    expect(text).not.toMatch(/4242|providerId|externalId|providerCategory|Faux/);
  });
});
