'use strict';
// Tests critiques : les transitions atomiques argent (livraison et remboursement une seule fois).
const db = require('../helpers/db');
const Order = require('../../models/Order');
const User = require('../../models/User');
const Provider = require('../../models/Provider');
const Service = require('../../models/Service');
const { deliverOrder, refundOrderOnce } = require('../../services/providerEngine/settlement');

beforeAll(() => db.connect());
afterAll(() => db.disconnect());
afterEach(() => db.clearAll());

async function setup() {
  const user = await User.create({ name: 'U', email: `u${Date.now()}@t.com`, password: 'testpass123', balance: 10 });
  const service = await Service.create({ name: 'S', price: 5, category: 'IMEI', description: 'x' });
  const { encrypt } = require('../../utils/encryption');
  const provider = await Provider.create({ name: 'P', slug: `p${Date.now()}`, integrationType: 'dhru_fusion_pro', apiConfig: { baseUrl: 'http://localhost:1', apiKey: encrypt('tok') }, isActive: true });
  const order = await Order.create({
    userId: user._id,
    serviceId: service._id,
    serviceDetails: { name: 'S', price: 5, category: 'IMEI' },
    status: 'En cours',
    amount: 5,
    providerId: provider._id,
    providerState: 'submitted',
    providerOrderUuid: 'uuid-1',
  });
  return { user, order, provider };
}

// ─── deliverOrder ─────────────────────────────────────────────────────────

test('deliverOrder livre la commande exactement une fois (success)', async () => {
  const { order } = await setup();
  const r = await deliverOrder(String(order._id), { status: 'success', replay: 'CODE', raw: null });
  expect(r.delivered).toBe(true);
  expect(r.alreadyDelivered).toBe(false);
  const updated = await Order.findById(order._id).lean();
  expect(updated.providerState).toBe('success');
  expect(updated.status).toBe('Terminé');
  expect(updated.providerReplay).toBe('CODE');
});

test('deliverOrder idempotent : second appel ne livre pas', async () => {
  const { order } = await setup();
  await deliverOrder(String(order._id), { status: 'success', replay: 'CODE', raw: null });
  const r2 = await deliverOrder(String(order._id), { status: 'success', replay: 'CODE2', raw: null });
  expect(r2.delivered).toBe(false);
  expect(r2.alreadyDelivered).toBe(true);
  // Le replay ne doit pas avoir changé
  const updated = await Order.findById(order._id).lean();
  expect(updated.providerReplay).toBe('CODE');
});

test('deliverOrder refuse rejected quand déjà success', async () => {
  const { order } = await setup();
  await deliverOrder(String(order._id), { status: 'success', replay: 'OK', raw: null });
  const r2 = await deliverOrder(String(order._id), { status: 'rejected', replay: null, raw: null });
  expect(r2.delivered).toBe(false);
});

// ─── refundOrderOnce ───────────────────────────────────────────────────────

test('refundOrderOnce crédite le solde exactement une fois', async () => {
  const { user, order } = await setup();
  // Passer la commande à rejected d'abord
  await Order.findByIdAndUpdate(order._id, { $set: { providerState: 'rejected', status: 'Rejeté' } });

  const r = await refundOrderOnce(String(order._id), { reason: 'Test remboursement', adminId: null });
  expect(r.refunded).toBe(true);
  expect(r.alreadyRefunded).toBe(false);

  const updatedOrder = await Order.findById(order._id).lean();
  expect(updatedOrder.status).toBe('Remboursé');

  const updatedUser = await User.findById(user._id).lean();
  expect(updatedUser.balance).toBe(15); // 10 + 5
});

test('refundOrderOnce idempotent : second appel ne crédite pas', async () => {
  const { user, order } = await setup();
  await Order.findByIdAndUpdate(order._id, { $set: { providerState: 'rejected', status: 'Rejeté' } });

  await refundOrderOnce(String(order._id), { reason: 'Test', adminId: null });
  const r2 = await refundOrderOnce(String(order._id), { reason: 'Test encore', adminId: null });
  expect(r2.alreadyRefunded).toBe(true);
  expect(r2.refunded).toBe(false);

  const updatedUser = await User.findById(user._id).lean();
  expect(updatedUser.balance).toBe(15); // toujours 15, pas 20
});

test('refundOrderOnce refuse si état non remboursable', async () => {
  const { order } = await setup();
  // État 'submitted' non remboursable
  const r = await refundOrderOnce(String(order._id), { reason: 'Test', adminId: null });
  expect(r.refunded).toBe(false);
  expect(r.alreadyRefunded).toBe(false);
  expect(r.error).toBeTruthy();
});

test('deux appels simultanés de remboursement → un seul crédit', async () => {
  const { user, order } = await setup();
  await Order.findByIdAndUpdate(order._id, { $set: { providerState: 'not_placed', status: 'Échoué' } });

  const [r1, r2] = await Promise.all([
    refundOrderOnce(String(order._id), { reason: 'concurrent', adminId: null }),
    refundOrderOnce(String(order._id), { reason: 'concurrent', adminId: null }),
  ]);

  const refundedCount = [r1, r2].filter(r => r.refunded).length;
  expect(refundedCount).toBe(1);

  const updatedUser = await User.findById(user._id).lean();
  expect(updatedUser.balance).toBe(15); // 10 + 5, pas 20
});
