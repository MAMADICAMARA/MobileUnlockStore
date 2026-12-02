'use strict';
const db = require('../helpers/db');
const Order = require('../../models/Order');
const User = require('../../models/User');
const Provider = require('../../models/Provider');
const ProviderService = require('../../models/ProviderService');
const Service = require('../../models/Service');
const { enqueueOrder } = require('../../services/providerEngine/dispatcher');
const mongoose = require('mongoose');

beforeAll(() => db.connect());
afterAll(() => db.disconnect());
afterEach(() => db.clearAll());

async function makeOrder(overrides = {}) {
  const user = await User.create({ name: 'Test', email: `u${Date.now()}@t.com`, password: 'testpass123', balance: 10 });
  const service = await Service.create({ name: 'Svc', price: 5, category: 'IMEI', description: 'x' });
  return Order.create({
    userId: user._id,
    serviceId: service._id,
    serviceDetails: { name: 'Svc', price: 5, category: 'IMEI' },
    status: 'En cours',
    amount: 5,
    providerState: null,
    ...overrides,
  });
}

async function makeProvider() {
  const { encrypt } = require('../../utils/encryption');
  return Provider.create({ name: 'P1', slug: `p${Date.now()}`, integrationType: 'dhru_fusion_pro', apiConfig: { baseUrl: 'http://localhost:1', apiKey: encrypt('tok') }, isActive: true });
}

test('enqueueOrder passe la commande à queued', async () => {
  const order = await makeOrder();
  const provider = await makeProvider();
  const result = await enqueueOrder(String(order._id), { providerId: String(provider._id), providerServiceCode: 'SVC1' });
  expect(result.queued).toBe(true);
  const updated = await Order.findById(order._id).lean();
  expect(updated.providerState).toBe('queued');
  expect(updated.providerProductId).toBe('SVC1');
  expect(String(updated.providerId)).toBe(String(provider._id));
});

test('enqueueOrder refuse si déjà en file', async () => {
  const order = await makeOrder({ providerState: 'queued' });
  const provider = await makeProvider();
  const result = await enqueueOrder(String(order._id), { providerId: String(provider._id), providerServiceCode: 'SVC1' });
  expect(result.queued).toBe(false);
});

test('enqueueOrder refuse si statut local inactif', async () => {
  const order = await makeOrder({ status: 'Terminé' });
  const provider = await makeProvider();
  const result = await enqueueOrder(String(order._id), { providerId: String(provider._id), providerServiceCode: 'SVC1' });
  expect(result.queued).toBe(false);
});

test('enqueueOrder lève NOT_FOUND si commande inconnue', async () => {
  const provider = await makeProvider();
  await expect(enqueueOrder(new mongoose.Types.ObjectId().toString(), { providerId: String(provider._id), providerServiceCode: 'X' }))
    .rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('idempotence : deux appels concurrents — un seul queued', async () => {
  const order = await makeOrder();
  const provider = await makeProvider();
  const id = String(order._id);
  const pid = String(provider._id);
  const [r1, r2] = await Promise.all([
    enqueueOrder(id, { providerId: pid, providerServiceCode: 'SVC1' }),
    enqueueOrder(id, { providerId: pid, providerServiceCode: 'SVC1' }),
  ]);
  expect(r1.queued !== r2.queued || (!r1.queued && !r2.queued)).toBe(true);
  const count = await Order.countDocuments({ _id: order._id, providerState: 'queued' });
  expect(count).toBe(1);
});
