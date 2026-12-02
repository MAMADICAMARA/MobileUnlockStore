'use strict';
// Tests de l'adaptateur Dhru contre un faux serveur HTTP.
const http = require('http');
const { encrypt } = require('../../utils/encryption');
const dhru = require('../../services/providers/adapters/dhruFusionPro');
const { PROVIDER_STATUS } = require('../../services/providers/core/states');
const { assertAdapter } = require('../../services/providers/contracts');

let server, port;
const requests = [];

beforeAll(() => new Promise((resolve) => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      const { url, method } = req;

      if (url === '/account') return res.end(JSON.stringify({ status: 'success', data: { balance: 100, currency_code: 'EUR', capabilities: { order_status: { available: true, path: '/order', lookup: ['order_uuid', 'reference_id'], bulk: true, max_items: 500, max_body_bytes: 262144, max_response_bytes: 8388608, unavailable_state: 'unavailable' }, feedback: { callback: true, polling: true } } } }));
      if (url === '/products') return res.end(JSON.stringify({ status: 'success', data: [{ product_id: 42, product_uuid: 'uuid-prod', name: 'Unlock iPhone', category: 'Apple', price: 2.5, currency_code: 'EUR', fields: [{ name: 'IMEI', label: 'IMEI', required: true, regex: '^\\d{15}$' }] }] }));
      if (url === '/order' && method === 'POST') return res.end(JSON.stringify({ status: 'success', data: [[{ order_uuid: 'ord-uuid-1', amount: 2.5, currency_code: 'EUR', reference_id: 'MUS-aaa-A1' }]] }));
      if (url.startsWith('/order?') && method === 'GET') return res.end(JSON.stringify({ status: 'success', data: { order_uuid: 'ord-uuid-1', status: 'in-process', replay: null } }));
      // Format réel : data.items indexé par UUID, replay = texte brut (pas base64 pour status read)
      if (url === '/order_query' && method === 'POST') return res.end(JSON.stringify({ status: 'success', code: 200, data: { schema: 1, lookup: 'order_uuid', client_id: 1, items: { 'ord-uuid-1': { state: 'found', status: 'success', replay: 'CODE-XYZ', order_uuid: 'ord-uuid-1' }, 'missing-uuid': { state: 'unavailable', order_uuid: 'missing-uuid' } } } }));

      res.statusCode = 404; res.end('{}');
    });
  });
  server.listen(0, '127.0.0.1', () => { port = server.address().port; resolve(); });
}));

afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => { requests.length = 0; });

function makeProvider(overrides = {}) {
  return { _id: 'p1', integrationType: 'dhru_fusion_pro', apiConfig: { baseUrl: `http://127.0.0.1:${port}`, apiKey: encrypt('tok'), ...((overrides.apiConfig) || {}) }, capabilities: null, fieldMapping: [], ...overrides };
}

test('assertAdapter : contrat respecté', () => {
  expect(() => assertAdapter(dhru, 'dhru')).not.toThrow();
});

test('getAccount retourne balance, currency et capabilities', async () => {
  const ctx = dhru.createContext(makeProvider());
  const acc = await dhru.getAccount(ctx);
  expect(acc.balance).toBe(100);
  expect(acc.currency).toBe('EUR');
  expect(acc.capabilities.orderStatus.available).toBe(true);
  expect(acc.capabilities.orderStatus.lookups).toContain('reference_id');
  expect(acc.capabilities.feedback.callback).toBe(true);
  expect(acc.warnings).toHaveLength(0);
});

test('getCatalog retourne les produits', async () => {
  const ctx = dhru.createContext(makeProvider());
  const items = await dhru.getCatalog(ctx);
  expect(items).toHaveLength(1);
  expect(items[0].externalId).toBe('42');
  expect(items[0].externalUuid).toBe('uuid-prod');
  expect(items[0].name).toBe('Unlock iPhone');
  expect(items[0].fields[0].name).toBe('IMEI');
});

test('placeOrder envoie le bon payload et retourne order_uuid', async () => {
  const ctx = dhru.createContext(makeProvider());
  const result = await dhru.placeOrder(ctx, {
    orderId: 'aaa', referenceId: 'MUS-aaa-A1', productCode: '42',
    fields: { IMEI: '490154203237518' }, quantityField: null, quantity: 1, workflow: 'polling',
  });
  expect(result.providerOrderUuid).toBe('ord-uuid-1');
  expect(result.amount).toBe(2.5);
  const sentReq = requests.find(r => r.url === '/order' && r.method === 'POST');
  expect(sentReq.body[0].product_id).toBe(42);
  expect(sentReq.body[0].fields[0].reference_id).toBe('MUS-aaa-A1');
  expect(sentReq.body[0].fields[0].IMEI).toBe('490154203237518');
});

test('placeOrder inclut feedback_url pour le workflow callback', async () => {
  const ctx = dhru.createContext(makeProvider());
  await dhru.placeOrder(ctx, { orderId: 'aaa', referenceId: 'MUS-aaa-A1', productCode: '42', fields: {}, quantityField: null, quantity: 1, workflow: 'callback', feedbackUrl: 'https://example.com/cb' });
  const sentReq = requests.find(r => r.url === '/order' && r.method === 'POST');
  expect(sentReq.body[0].feedback_url).toBe('https://example.com/cb');
});

test('getOrderStatus mappe in-process → processing', async () => {
  const ctx = dhru.createContext(makeProvider());
  const sr = await dhru.getOrderStatus(ctx, { providerOrderUuid: 'ord-uuid-1' });
  expect(sr.found).toBe(true);
  expect(sr.status).toBe(PROVIDER_STATUS.PROCESSING);
  expect(sr.rawStatus).toBe('in-process');
});

test('getOrderStatuses (bulk) retourne le replay en texte brut (pas de base64 pour status read)', async () => {
  const prov = makeProvider({ capabilities: { orderStatus: { available: true, bulk: true, path: '/order', lookups: ['order_uuid'], maxItems: 500, maxBodyBytes: 262144, maxResponseBytes: 8388608 }, feedback: { callback: true, polling: true } } });
  const ctx = dhru.createContext(prov);
  const map = await dhru.getOrderStatuses(ctx, [{ providerOrderUuid: 'ord-uuid-1' }, { providerOrderUuid: 'missing-uuid' }]);
  expect(map.has('ord-uuid-1')).toBe(true);
  const sr = map.get('ord-uuid-1');
  expect(sr.status).toBe(PROVIDER_STATUS.SUCCESS);
  expect(sr.replay).toBe('CODE-XYZ'); // texte brut : la doc dit "plain-text replay" pour les status reads
  // UUID manquant marqué unavailable
  const miss = map.get('missing-uuid');
  expect(miss.found).toBe(false);
  expect(miss.status).toBe(PROVIDER_STATUS.UNAVAILABLE);
});

test('parseFeedback décode le replay Base64 et lit order_id (format callback officiel)', () => {
  const ctx = dhru.createContext(makeProvider());
  // Format officiel : {reference_id, order_id (pas order_uuid), status, replay (base64)}
  const fb = dhru.parseFeedback(ctx, { body: { order_id: 'ord-uuid-1', reference_id: 'MUS-aaa-A1', status: 'success', replay: Buffer.from('UNLOCK-CODE-999').toString('base64') } });
  expect(fb.claimedStatus).toBe(PROVIDER_STATUS.SUCCESS);
  expect(fb.replayText).toBe('UNLOCK-CODE-999');
  expect(fb.verified).toBe(false);
  expect(fb.providerOrderUuid).toBe('ord-uuid-1'); // lu depuis order_id
});

test('token absent des requêtes journalisées', async () => {
  const logs = [];
  const ctx = dhru.createContext(makeProvider(), { logRequest: (e) => logs.push(e) });
  await dhru.getAccount(ctx);
  expect(logs.every(l => !JSON.stringify(l).includes('tok'))).toBe(true);
});
