'use strict';
// Comptes et accès : jetons, mot de passe oublié, blocages, données publiques, e-mails, limites.

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { api, M, account, settle, outbox } = require('../helpers/shop')();

const PASSWORD = 'MotDePasse#2026';
const NEW_PASSWORD = 'Nouveau#2026';
const login = (email, body = {}) => api('POST', '/api/auth/login', { body: { email, password: PASSWORD, ...body } });
const profile = (token) => api('GET', '/api/auth/profile', { as: { token } });

describe('Jetons de connexion', () => {
  test('vérifier un e-mail déjà confirmé ne donne jamais de jeton', async () => {
    for (const role of ['client', 'admin']) {
      const someone = await account(role);
      for (const body of [{ userId: someone.id, code: '000000' }, { verificationId: someone.id, code: '000000' }]) {
        const r = await api('POST', '/api/auth/verify-email', { body });
        expect(r.status).toBe(400);
        expect(JSON.stringify(r.body)).not.toContain('token');
      }
    }
  });

  test('changer son mot de passe déconnecte les autres appareils, pas celui-ci', async () => {
    const me = await account();
    const r = await api('PUT', '/api/auth/change-password', { as: me, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } });
    expect(r.status).toBe(200);
    expect((await profile(me.token)).status).toBe(401);
    expect((await profile(r.body.token)).status).toBe(200);
  });

  test('jeton falsifié, sans signature ou d\'un autre rôle : refusé', async () => {
    const me = await account();
    const payload = { id: me.id, _id: me.id, role: 'admin' };
    expect((await profile(jwt.sign(payload, 'autre-cle'))).status).toBe(401);
    expect((await profile(jwt.sign(payload, '', { algorithm: 'none' }))).status).toBe(401);
    expect((await api('GET', '/api/admin/users', { as: { token: jwt.sign(payload, process.env.JWT_SECRET) } })).status).toBe(403);
  });

  test('base de données en panne : 503, le client reste connecté', async () => {
    const me = await account();
    jest.spyOn(M('User'), 'findById').mockImplementationOnce(() => { throw new mongoose.mongo.MongoNetworkError('coupée'); });
    expect((await profile(me.token)).status).toBe(503);
    expect((await profile(me.token)).status).toBe(200);
  });
});

describe('Mot de passe oublié', () => {
  const ask = (email) => api('POST', '/api/auth/forgot-password', { body: { email } });
  const reset = (token, password = NEW_PASSWORD) => api('POST', '/api/auth/reset-password', { body: { token, password } });
  const tokenFor = async (me) => {
    await ask(me.email);
    await settle(100);
    return me.mails().at(-1).html.match(/reset-password#([0-9a-f]{64})/)[1];
  };

  test('lien reçu, nouveau mot de passe, anciens jetons refusés, lien à usage unique', async () => {
    const me = await account();
    const token = await tokenFor(me);
    expect(JSON.stringify(await M('User').collection.findOne({ _id: me.user._id }))).not.toContain(token); // seule l'empreinte est gardée
    expect((await reset(token)).status).toBe(200);
    expect((await profile(me.token)).status).toBe(401);
    expect((await login(me.email)).status).toBe(401);
    expect([200, 202]).toContain((await login(me.email, { password: NEW_PASSWORD })).status);
    expect(await reset(token)).toMatchObject({ status: 400, body: { code: 'RESET_INVALID' } });
  });

  test('lien expiré, inventé ou mal formé : refusé', async () => {
    const me = await account();
    const token = await tokenFor(me);
    await M('User').updateOne({ _id: me.user._id }, { $set: { resetExpires: new Date(Date.now() - 1000) } });
    for (const value of [token, 'a'.repeat(64), '', { $ne: null }]) expect((await reset(value)).status).toBe(400);
  });

  test('même réponse que l\'adresse existe ou non', async () => {
    const me = await account();
    const [known, unknown] = [await ask(me.email), await ask('personne@test.local')];
    expect(known.status).toBe(unknown.status);
    expect(known.body).toEqual(unknown.body);
  });
});

test('inscription : même réponse que l\'adresse soit déjà prise ou non', async () => {
  const me = await account();
  const signup = (email) => api('POST', '/api/auth/register', { body: { name: 'Nouveau', email, password: PASSWORD, country: 'GN' } });
  const [taken, free] = [await signup(me.email), await signup('libre@test.local')];
  expect(taken.status).toBe(free.status);
  expect(Object.keys(taken.body)).toEqual(Object.keys(free.body));
});

test('double authentification : 5 codes faux, puis blocage, même avec le bon code', async () => {
  const me = await account('admin', { twoFactorEnabled: true });
  await M('User').updateOne({ _id: me.user._id }, { $set: { twoFactorSecret: require('../../utils/encryption').encrypt('SECRET') } });
  const statuses = [];
  for (let i = 0; i < 7; i += 1) statuses.push((await login(me.email, { twoFactorCode: '000000' })).status);
  expect(statuses.slice(-2)).toEqual([423, 423]);
  expect((await login(me.email, { twoFactorCode: '123456' })).status).toBe(423);
});

test('un nom contenant du HTML reste du texte dans tous les e-mails', async () => {
  const name = '<a href="https://piege.invalid">Cliquez</a>';
  const me = await account('client', { name });
  await api('POST', '/api/auth/register', { body: { name, email: 'victime@test.local', password: PASSWORD, country: 'GN' } });
  await api('POST', '/api/support/contact', { body: { name, email: 'x@test.local', subject: name, message: `${name} bonjour à tous` } });
  await api('POST', '/api/auth/forgot-password', { body: { email: me.email } });
  await settle(100);
  expect(outbox.length).toBeGreaterThanOrEqual(2);
  for (const mail of outbox) expect(mail.html).not.toContain('<a href="https://piege.invalid"');
});

describe('Forum public', () => {
  test('aucun identifiant de compte n\'est donné aux visiteurs', async () => {
    await M('SystemSettings').create({ key: 'global', forumEnabled: true });
    const [author, admin] = [await account(), await account('admin')];
    const category = await M('ForumCategory').create({ name: 'iPhone', slug: 'iphone' });
    for (const who of [author, admin]) {
      await api('POST', '/api/forum/threads', { as: who, body: { title: 'Mon iPhone est bloqué', body: 'Voici le détail du problème.', categoryId: String(category._id), type: 'question' } });
    }
    const threads = (await api('GET', '/api/forum/threads')).body.data.threads;
    expect(threads).toHaveLength(2);
    await api('POST', `/api/forum/threads/${threads[0]._id}/replies`, { as: author, body: { body: 'Une réponse utile.' } });
    const full = JSON.stringify([threads, (await api('GET', `/api/forum/threads/${threads[0]._id}`)).body]);
    for (const secret of [author.id, admin.id, author.email, admin.email]) expect(full).not.toContain(secret);
  });
});

describe('Limites de débit', () => {
  test('deux clients derrière la même adresse ont chacun leur compteur', async () => {
    const [a, b] = [await account(), await account()];
    const from = '10.200.0.1';
    const codes = [];
    for (let i = 0; i < 12; i += 1) codes.push((await api('PUT', '/api/auth/change-password', { as: a, from, body: {} })).status);
    expect(codes.at(-1)).toBe(429);
    expect((await api('PUT', '/api/auth/change-password', { as: b, from, body: {} })).status).toBe(400);
  });

});

describe('Journal de l\'espace admin', () => {
  const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
  const loginFrom = async (me, from) => {
    await api('POST', '/api/auth/login', { from, headers: { 'User-Agent': PHONE }, body: { email: me.email, password: PASSWORD } });
    await settle();
    return M('ActivityLog').findOne({ userId: me.user._id, action: 'LOGIN' }).sort({ _id: -1 }).lean();
  };

  test('l\'adresse notée est celle de l\'appareil, pas celle inventée par le visiteur', async () => {
    const app = require('../../app');
    const me = await account();
    expect(await loginFrom(me, '6.6.6.6, 10.9.9.9')).toMatchObject({ ip: '10.9.9.9', userAgent: PHONE });

    const hops = app.get('trust proxy');
    app.set('trust proxy', 2); // en ligne : appareil → Cloudflare → Render
    try {
      expect(await loginFrom(me, '6.6.6.6, 203.0.113.7, 172.70.1.1')).toMatchObject({ ip: '203.0.113.7' });
    } finally {
      app.set('trust proxy', hops);
    }
  });

  test('l\'admin reçoit l\'adresse et l\'appareil de chaque ligne, pour tous ou pour un seul compte', async () => {
    const [admin, a, b] = [await account('admin'), await account(), await account()];
    await loginFrom(a, '203.0.113.1');
    await loginFrom(b, '203.0.113.2');
    const all = await api('GET', '/api/activity', { as: admin });
    expect(all.body.logs.map((log) => log.ip).sort()).toEqual(['203.0.113.1', '203.0.113.2']);
    expect(all.body.logs.every((log) => log.userAgent === PHONE)).toBe(true);
    const one = await api('GET', `/api/activity?userId=${b.id}`, { as: admin });
    expect(one.body.logs.map((log) => log.ip)).toEqual(['203.0.113.2']);
    expect((await api('GET', '/api/activity', { as: a })).status).toBe(403);
  });
});
