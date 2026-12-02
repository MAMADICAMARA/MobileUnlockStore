'use strict';
/**
 * Serveur HTTP local qui simule l'API Dhru Fusion Pro / UnlockRapide Pro.
 * Usage : node tests/mock-provider-server.js [PORT]   (défaut : 7070)
 *
 * Contrôle du comportement via POST /mock-control :
 *   { scenario: 'placement_ok' }         → POST /order répond avec un UUID
 *   { scenario: 'placement_fail' }        → POST /order répond 400 erreur
 *   { scenario: 'placement_timeout' }     → POST /order ne répond jamais (timeout simulé)
 *   { scenario: 'status_processing' }     → POST /order_query retourne in-process
 *   { scenario: 'status_success' }        → POST /order_query retourne success + replay
 *   { scenario: 'status_rejected' }       → POST /order_query retourne rejected
 *   { scenario: 'status_unavailable' }    → POST /order_query retourne unavailable
 *   { scenario: 'callback_trigger' }      → (voir note ci-dessous)
 *
 * Base URL à configurer dans l'admin : http://localhost:PORT
 * Clé API à mettre dans le fournisseur : n'importe quoi (ex: "test-token")
 */

const http = require('http');
const PORT = parseInt(process.argv[2] || '7070', 10);

let scenario = 'placement_ok';
let callLog = [];

const PRODUCTS = [
  {
    product_id: 101,
    product_uuid: 'prod-uuid-101',
    name: 'Déblocage iPhone AT&T (TEST)',
    category: 'iPhone',
    price: 2.50,
    currency_code: 'USD',
    fields: [
      { name: 'IMEI', label: 'IMEI', type: 'text', required: true, regex: '^\\d{15}$' },
    ],
  },
  {
    product_id: 102,
    product_uuid: 'prod-uuid-102',
    name: 'Déblocage Samsung Factory (TEST)',
    category: 'Samsung',
    price: 1.80,
    currency_code: 'USD',
    fields: [
      { name: 'IMEI', label: 'IMEI', type: 'text', required: true },
      { name: 'Email', label: 'Email de livraison', type: 'email', required: false },
    ],
  },
];

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
function ok(res, data, message = 'OK') {
  json(res, 200, { status: 'success', code: 200, message, data });
}
function err(res, code, message, appCode = code) {
  json(res, code, { status: 'error', code: appCode, message });
}

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString();
  let body = null;
  if (rawBody) { try { body = JSON.parse(rawBody); } catch { body = null; } }

  const entry = { ts: new Date().toISOString(), method: req.method, url: req.url, body: body || rawBody || null };
  callLog.push(entry);
  console.log(`[MOCK] ${req.method} ${req.url}  scenario=${scenario}`);

  // ─── Contrôle du mock ─────────────────────────────────────────────────────
  if (req.url === '/mock-control' && req.method === 'POST') {
    if (body && body.scenario) {
      scenario = body.scenario;
      console.log(`[MOCK] Scénario changé → ${scenario}`);
    }
    return json(res, 200, { scenario, callCount: callLog.length });
  }
  if (req.url === '/mock-calls' && req.method === 'GET') {
    return json(res, 200, { calls: callLog.slice(-20), total: callLog.length });
  }
  if (req.url === '/mock-reset' && req.method === 'POST') {
    callLog = [];
    scenario = body?.scenario || 'placement_ok';
    return json(res, 200, { reset: true, scenario });
  }

  // ─── Auth check ───────────────────────────────────────────────────────────
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return err(res, 401, 'Token manquant', 401);

  // ─── GET /account ─────────────────────────────────────────────────────────
  if (req.url === '/account' && req.method === 'GET') {
    return ok(res, {
      balance: 150.00,
      currency_code: 'USD',
      capabilities: {
        order_status: {
          version: 1, mode: 'polling', path: 'order_query', lookup: 'order_uuid',
          max_items: 1000, max_body_bytes: 262144, max_response_bytes: 8388608,
          unavailable_state: 'unavailable', available: true, bulk: true,
        },
        feedback: { callback: true, polling: true },
      },
    });
  }

  // ─── GET /products ────────────────────────────────────────────────────────
  if (req.url === '/products' && req.method === 'GET') {
    return ok(res, PRODUCTS);
  }

  // ─── POST /order ──────────────────────────────────────────────────────────
  if (req.url === '/order' && req.method === 'POST') {
    if (scenario === 'placement_fail') {
      return err(res, 400, 'Product not found or service unavailable', 400);
    }
    if (scenario === 'placement_timeout') {
      // Ne répond jamais → le client timeout
      console.log('[MOCK] Simule un timeout (aucune réponse)');
      return; // délibérément rien
    }
    // OK — retourne un UUID
    const orderUuid = `MOCK-${Date.now()}`;
    const amount = 2.50;
    return ok(res, [[{ order_uuid: orderUuid, amount, currency_code: 'USD', reference_id: body?.[0]?.fields?.[0]?.reference_id || null }]], '1 Order submitted');
  }

  // ─── POST /order_query ────────────────────────────────────────────────────
  if (req.url === '/order_query' && req.method === 'POST') {
    const ids = (body && Array.isArray(body.ids)) ? body.ids : [];
    const items = {};
    for (const id of ids) {
      if (scenario === 'status_processing') {
        items[id] = { state: 'found', order_uuid: id, status: 'in-process', replay: null };
      } else if (scenario === 'status_success') {
        items[id] = { state: 'found', order_uuid: id, status: 'success', replay: 'UNLOCK-CODE-TEST-123' };
      } else if (scenario === 'status_rejected') {
        items[id] = { state: 'found', order_uuid: id, status: 'rejected', replay: null };
      } else if (scenario === 'status_unavailable') {
        items[id] = { state: 'unavailable', order_uuid: id };
      } else {
        items[id] = { state: 'found', order_uuid: id, status: 'in-process', replay: null };
      }
    }
    return ok(res, { schema: 1, lookup: 'order_uuid', client_id: 1, items });
  }

  // ─── GET /order ───────────────────────────────────────────────────────────
  if (req.url.startsWith('/order?') && req.method === 'GET') {
    const params = new URLSearchParams(req.url.split('?')[1]);
    const uuid = params.get('order_uuid');
    if (scenario === 'status_success') {
      return ok(res, { order_uuid: uuid, status: 'success', replay: 'UNLOCK-CODE-TEST-123', quantity: 1, date_completed: new Date().toISOString() });
    }
    if (scenario === 'status_rejected') {
      return ok(res, { order_uuid: uuid, status: 'rejected', replay: null, quantity: 1 });
    }
    return ok(res, { order_uuid: uuid, status: 'in-process', replay: null, quantity: 1 });
  }

  err(res, 404, 'Not found', 404);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n[MOCK] Serveur fournisseur démarré → http://127.0.0.1:${PORT}`);
  console.log(`[MOCK] Scénario actif : ${scenario}`);
  console.log(`[MOCK] Endpoints de contrôle :`);
  console.log(`  POST /mock-control  { scenario: "..." }   → changer le scénario`);
  console.log(`  GET  /mock-calls                          → voir les appels reçus`);
  console.log(`  POST /mock-reset    { scenario: "..." }   → réinitialiser`);
  console.log(`\nScénarios disponibles :`);
  console.log(`  placement_ok / placement_fail / placement_timeout`);
  console.log(`  status_processing / status_success / status_rejected / status_unavailable\n`);
});
