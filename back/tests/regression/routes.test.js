'use strict';
// Toutes les routes de l'application, y compris celles ajoutées plus tard : la liste est lue dans l'application.
//  - une demande mal formée donne un refus clair, jamais 500 ;
//  - aucune route admin ne répond à un client ou à un visiteur ;
//  - aucune route n'est ouverte au public sans figurer ci-dessous.

const { app, api, M, account, provider, product } = require('../helpers/shop')();

const PUBLIC = [
  'GET /',
  'POST /api/auth/register', 'POST /api/auth/verify-email', 'POST /api/auth/login', 'POST /api/auth/forgot-password', 'POST /api/auth/reset-password',
  'GET /api/services', 'GET /api/services/stats', 'GET /api/services/popular', 'GET /api/services/recent', 'GET /api/services/:id', 'GET /api/catalog/public',
  'GET /api/system/status', 'GET /api/system/display-rate', 'GET /api/faq', 'GET /api/tutorials', 'POST /api/support/contact',
  'GET /api/forum/categories', 'GET /api/forum/categories/:slug/threads', 'GET /api/forum/threads', 'GET /api/forum/threads/:id',
  'GET /api/payments/settings', 'POST /api/payments/webhook/:providerSlug', 'POST /api/provider-feedback/:slug', 'POST /api/webhook/:slug',
];
const ADMIN = /^(\w+ \/api\/(admin|providers|provider-(?!feedback)|orders\/admin|activity(?!\/me)|notifications\/all|payments\/(transactions|providers\/))|PUT \/api\/(payments\/settings|system))/;

/** Adresse de montage d'un routeur, retrouvée en essayant les morceaux connus de son expression. */
function listRoutes() {
  const routes = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        const paths = [].concat(layer.route.path).filter((p) => typeof p === 'string');
        for (const path of paths) {
          for (const method of Object.keys(layer.route.methods)) routes.push({ method: method.toUpperCase(), path: `${prefix}${path === '/' && prefix ? '' : path}` });
        }
      } else if (layer.handle && layer.handle.stack) {
        for (const mount of mountsOf(layer)) walk(layer.handle.stack, prefix + mount);
      }
    }
  };
  walk(app._router.stack, '');
  return routes.filter((route, i) => routes.findIndex((r) => r.method === route.method && r.path === route.path) === i);
}
function mountsOf(layer) {
  if (layer.regexp.fast_slash) return [''];
  const source = layer.regexp.source;
  const found = [...source.matchAll(/\\\/[\w\\/-]+?(?=\\\/\?\(\?=)/g)].map((m) => m[0].replace(/\\/g, ''));
  if (!found.length) throw new Error(`Montage non reconnu : ${source}`);
  return found;
}

const ROUTES = listRoutes();
const nameOf = ({ method, path }) => `${method} ${path}`;

test('la liste couvre l\'application', () => {
  expect(ROUTES.length).toBeGreaterThan(110);
  for (const route of PUBLIC) expect(ROUTES.map(nameOf)).toContain(route);
});

test('sans connexion, seules les routes publiques prévues répondent', async () => {
  await M('SystemSettings').create({ key: 'global', forumEnabled: true, tutorialsEnabled: true });
  const open = [];
  for (const route of ROUTES) {
    const url = route.path.replace(/:\w+/g, '65a000000000000000000001');
    const { status } = await api(route.method, url, route.method === 'GET' ? {} : { body: {} });
    if (status !== 401 && !PUBLIC.includes(nameOf(route))) open.push(`${nameOf(route)} → ${status}`);
  }
  expect(open).toEqual([]);
});

test('un client n\'entre sur aucune route admin', async () => {
  const client = await account();
  const open = [];
  for (const route of ROUTES.filter((r) => ADMIN.test(nameOf(r)))) {
    const { status } = await api(route.method, route.path.replace(/:\w+/g, '65a000000000000000000001'), { as: client, ...(route.method === 'GET' ? {} : { body: {} }) });
    if (status !== 403) open.push(`${nameOf(route)} → ${status}`);
  }
  expect(open).toEqual([]);
});

test('demandes mal formées sur toutes les routes : jamais 500', async () => {
  await M('SystemSettings').create({ key: 'global', forumEnabled: true, tutorialsEnabled: true });
  await M('PaymentSettings').create({ key: 'global', automaticPaymentEnabled: true });
  const item = await product(await provider());
  const FIELDS = ['email', 'password', 'name', 'amount', 'status', 'role', 'userId', 'orderId', 'title', 'body', 'message', 'subject', 'token', 'code', 'price', 'category', 'fields', 'limits',
    'providerId', 'serviceId', 'catalogItemId', 'userSubmittedData', 'quantity', 'deliveryData', 'reason', 'note', 'url', 'question', 'answer', 'value', 'enabled', 'forumEnabled', 'maintenanceMode'];
  const bodies = [{}, [], ...[{ $ne: null }, ['x'], 5, null, true, 'a'.repeat(6000), ''].map((value) => Object.fromEntries(FIELDS.map((f) => [f, value])))];
  const ids = ['abc', '65a000000000000000000001', String(item._id), '%00', '$ne'];
  const query = '?page=-1&limit=abc&search[$ne]=1&status[]=x&category=%00&lang=zz&providerId=abc&sort=__proto__&direction=x';

  const broken = [];
  for (const route of ROUTES) {
    const admin = await account('admin'); // un compte par route : certaines changent le mot de passe ou le rôle
    const hasId = route.path.includes(':');
    for (const id of hasId ? ids : ['']) {
      const url = route.path.replace(/:\w+/g, id);
      const tries = route.method === 'GET' ? [['', undefined], [query, undefined]] : (!hasId || id === ids[1] ? bodies : bodies.slice(0, 1)).map((body) => ['', body]);
      for (const [suffix, body] of tries) {
        const r = await api(route.method, url + suffix, { as: admin, ...(body === undefined ? {} : { body }) });
        if (r.status >= 500) broken.push(`${nameOf(route)} ${id} ${JSON.stringify(body)?.slice(0, 80)} → ${r.status}`);
      }
    }
  }
  expect(broken.slice(0, 20)).toEqual([]);
}, 300000);
