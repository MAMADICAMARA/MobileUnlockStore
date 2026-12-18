'use strict';
const request = require('supertest');

// otplib est publié en ESM : Jest ne peut pas le charger, et il ne sert pas ici.
jest.mock('otplib', () => ({}));
// Route qui plante exprès, pour vérifier qu'une vraie panne reste enregistrée dans les logs système.
jest.mock('../../routes/faqRoutes', () => {
  const router = require('express').Router();
  router.get('/panne', () => { throw new Error('panne simulée'); });
  return router;
});

const SITE = 'https://gsmfacile.test';
process.env.ALLOWED_ORIGINS = `http://localhost:5173, ${SITE}`;

const db          = require('../helpers/db');
const ActivityLog = require('../../models/ActivityLog');
const User        = require('../../models/User');
const app         = require('../../app');

const STATUS = '/api/system/status';
const VERCEL = 'https://mobile-unlock-store-abc123-equipe.vercel.app';

let writeLog, warn;

beforeAll(db.connect);
afterAll(db.disconnect);
beforeEach(() => {
  writeLog = jest.spyOn(ActivityLog, 'create');
  warn     = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('origines autorisées', () => {
  test('le site reçoit les en-têtes CORS', async () => {
    const res = await request(app).get(STATUS).set('Origin', SITE);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(SITE);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  test('la vérification préalable du navigateur est acceptée', async () => {
    const res = await request(app).options('/api/auth/login')
      .set('Origin', SITE)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(SITE);
  });

  // Les confirmations de paiement et les appels entre serveurs n'envoient pas d'Origin.
  test('une requête sans Origin passe', async () => {
    const res = await request(app).get(STATUS);
    expect(res.status).toBe(200);
  });
});

describe('origines refusées', () => {
  test.each([
    VERCEL,
    'https://gsmfacile.test.evil.com',
    'https://evil-gsmfacile.test',
    'http://gsmfacile.test',
    'https://gsmfacile.test:8443',
    'null',
  ])('%s : 403, sans en-tête CORS ni ligne dans les logs système', async (origin) => {
    const res = await request(app).get(STATUS).set('Origin', origin);
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.text).not.toContain(origin);
    expect(writeLog).not.toHaveBeenCalled();
  });

  test('la vérification préalable du navigateur est refusée', async () => {
    const res = await request(app).options('/api/auth/login')
      .set('Origin', VERCEL)
      .set('Access-Control-Request-Method', 'POST');
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  // Un formulaire envoyé par un autre site ne déclenche pas de vérification préalable.
  test('la route demandée n\'est pas exécutée', async () => {
    const findUser = jest.spyOn(User, 'findOne');
    const res = await request(app).post('/api/auth/login').type('form')
      .set('Origin', 'https://evil.com')
      .send({ email: 'a@b.com', password: 'x' });
    expect(res.status).toBe(403);
    expect(findUser).not.toHaveBeenCalled();
  });

  // Le contrôle CORS passe avant le limiteur de débit : un refus ne doit donc rien écrire en base.
  test('une rafale de refus n\'écrit rien en base', async () => {
    const codes = await Promise.all(
      Array.from({ length: 150 }, () => request(app).get(STATUS).set('Origin', VERCEL).then((r) => r.status))
    );
    expect(new Set(codes)).toEqual(new Set([403]));
    expect(writeLog).not.toHaveBeenCalled();
  });

  test('l\'origine refusée reste visible dans la console, sans dépasser 200 caractères', async () => {
    await request(app).get(STATUS).set('Origin', VERCEL);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining(VERCEL));
    await request(app).get(STATUS).set('Origin', `https://${'a'.repeat(5000)}.com`);
    expect(warn.mock.lastCall[0].length).toBeLessThan(250);
  });
});

test('une vraie panne est toujours enregistrée dans les logs système', async () => {
  const res = await request(app).get('/api/faq/panne').set('Origin', SITE);
  expect(res.status).toBe(500);
  expect(writeLog).toHaveBeenCalledTimes(1);
  expect(writeLog.mock.calls[0][0]).toMatchObject({
    action: 'SERVER_ERROR', category: 'system', status: 'failure',
    details: { method: 'GET', url: '/api/faq/panne', message: 'panne simulée' },
  });
});
