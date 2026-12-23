'use strict';
// Retour des résultats en mode callback (apiConfig.dhruFeedbackMode) : comptes Dhru qui n'annoncent pas order_status,
// comme GSM Africa (2026-12-23), et refusent donc les commandes en mode polling. Le mode polling, par défaut,
// reste celui des fournisseurs existants (UnlockRapide) : il ne doit pas changer.

const { api, M, account, provider, product, buy, tick, later, purchases, supplier } = require('../helpers/shop')();
const { ENGINE_STATE } = require('../../services/providers/core/states');

const BASE = 'https://boutique.example.test';
let saved;
beforeEach(() => { saved = process.env.PROVIDER_CALLBACK_BASE_URL; delete process.env.PROVIDER_CALLBACK_BASE_URL; });
afterEach(() => {
  if (saved === undefined) delete process.env.PROVIDER_CALLBACK_BASE_URL;
  else process.env.PROVIDER_CALLBACK_BASE_URL = saved;
});

async function supplierIn(mode) {
  const from = await provider();
  if (mode) await M('Provider').updateOne({ _id: from._id }, { $set: { 'apiConfig.dhruFeedbackMode': mode } });
  return M('Provider').findById(from._id).lean();
}
async function ordered(from) {
  const client = await account('client', { balance: 100000 });
  const r = await buy(client, await product(from));
  expect(r.status).toBe(201);
  return r.body.data._id;
}
const orderOf = (id) => M('Order').findById(id).lean();
const sentOrder = () => [].concat(purchases().at(-1).body[0].fields)[0];

test('callback : adresse de retour dans la commande, en-tête callback ; un callback seul ne livre rien, la relecture du statut livre', async () => {
  process.env.PROVIDER_CALLBACK_BASE_URL = `${BASE}/`;
  const from = await supplierIn('callback');
  const id = await ordered(from);
  await tick();

  expect(purchases()).toHaveLength(1);
  expect(sentOrder().feedback_url).toBe(`${BASE}/api/provider-feedback/${from.slug}`);
  expect(purchases()[0].body[0]).not.toHaveProperty('feedback_url');
  expect(purchases()[0].headers['x-dhru-feedback-mode']).toBe('callback');
  const placed = await orderOf(id);
  expect(placed.providerWorkflow).toBe('callback');

  // Le fournisseur annonce « success », mais sa lecture authentifiée dit encore « in-process » : rien n'est livré.
  const claim = { reference_id: placed.providerReferenceId, order_id: placed.providerOrderUuid, status: 'success', replay: Buffer.from('FAUX-CODE').toString('base64') };
  const r = await api('POST', `/api/provider-feedback/${from.slug}`, { body: claim });
  expect(r.status).toBe(200);
  await tick();
  expect((await orderOf(id)).providerState).not.toBe(ENGINE_STATE.SUCCESS);

  supplier.tracking = 'success';
  await tick(later(60));
  const done = await orderOf(id);
  expect(done.providerState).toBe(ENGINE_STATE.SUCCESS);
  expect(JSON.stringify(done)).not.toContain('FAUX-CODE');
  expect(purchases()).toHaveLength(1); // jamais renvoyée
});

test.each([[undefined], ['http://boutique.example.test'], ['pas une adresse']])(
  'callback sans adresse HTTPS valide (%s) : rien ne part, la commande revient à l\'admin',
  async (base) => {
    if (base !== undefined) process.env.PROVIDER_CALLBACK_BASE_URL = base;
    const id = await ordered(await supplierIn('callback'));
    await tick();
    expect(purchases()).toHaveLength(0);
    const order = await orderOf(id);
    expect(order.providerState).toBe(ENGINE_STATE.MANUAL);
    expect(order.providerLastError).toMatch(/PROVIDER_CALLBACK_BASE_URL/);
  },
);

test.each([[null], ['polling']])('polling (réglage %s, fournisseurs existants) : inchangé, même avec une adresse de retour configurée', async (mode) => {
  process.env.PROVIDER_CALLBACK_BASE_URL = BASE;
  const id = await ordered(await supplierIn(mode));
  await tick();
  expect(purchases()).toHaveLength(1);
  expect(purchases()[0].headers['x-dhru-feedback-mode']).toBe('polling');
  expect(JSON.stringify(purchases()[0].body)).not.toContain('feedback_url');
  expect((await orderOf(id)).providerWorkflow).toBe('polling');
});

test('activation de l\'automatisation refusée en callback sans adresse HTTPS', async () => {
  const admin = await account('admin');
  const from = await supplierIn('callback');
  await M('Provider').updateOne({ _id: from._id }, { $set: { automationEnabled: false } });
  const r = await api('PUT', `/api/providers/${from._id}/automation`, { as: admin, body: { enabled: true, confirmations: {} } });
  expect(r.status).toBe(412);
  expect(JSON.stringify(r.body)).toMatch(/PROVIDER_CALLBACK_BASE_URL/);
});

test('le réglage se modifie par l\'administration et refuse toute autre valeur', async () => {
  const admin = await account('admin');
  const from = await supplierIn(null);
  const ok = await api('PUT', `/api/providers/${from._id}`, { as: admin, body: { apiConfig: { dhruFeedbackMode: 'callback' } } });
  expect(ok.status).toBe(200);
  expect((await M('Provider').findById(from._id).lean()).apiConfig.dhruFeedbackMode).toBe('callback');
  const bad = await api('PUT', `/api/providers/${from._id}`, { as: admin, body: { apiConfig: { dhruFeedbackMode: 'webhook' } } });
  expect(bad.status).toBe(400);
  expect((await M('Provider').findById(from._id).lean()).apiConfig.dhruFeedbackMode).toBe('callback');
});
