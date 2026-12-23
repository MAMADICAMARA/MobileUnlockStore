'use strict';
// Inscription : aucun compte n'existe avant le bon code ; les demandes abandonnées
// s'effacent seules (index TTL) ; les comptes existants ne sont jamais touchés.
const express = require('express');
const request = require('supertest');

// otplib est publié en ESM (non chargeable sous Jest) ; emails et journal simulés :
// aucun vrai email n'est envoyé, le code est lu dans les appels du faux sendEmailVerification.
jest.mock('otplib', () => ({ generateSecret: jest.fn(), generateURI: jest.fn(), verify: jest.fn() }));
jest.mock('../../utils/sendEmail', () => ({
  sendWelcome:           jest.fn().mockResolvedValue(undefined),
  sendEmailVerification: jest.fn().mockResolvedValue(undefined),
  sendEmailOTP:          jest.fn().mockResolvedValue(undefined),
  sendAccountExists:     jest.fn().mockResolvedValue(undefined),
  sendPasswordReset:     jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../utils/activityLogger', () => ({ logActivity: jest.fn().mockResolvedValue(undefined) }));

const db   = require('../helpers/db');
const { configureSecurity } = require('../helpers/security');
const User = require('../../models/User');
const PendingRegistration = require('../../models/PendingRegistration');
const { sendEmailVerification, sendAccountExists } = require('../../utils/sendEmail');
const { register, verifyEmail, login } = require('../../controllers/authController');

const { catchAsyncErrors, errorHandler } = require('../../middleware/errors');

catchAsyncErrors();
const app = express();
app.use(express.json());
app.post('/api/auth/register', register);
app.post('/api/auth/verify-email', verifyEmail);
app.post('/api/auth/login', login);
app.use(errorHandler);

const PASSWORD = 'MotDePasse123';
const INVALID  = "Demande d'inscription introuvable ou expirée. Recommencez l'inscription.";
let seq = 0;

const nextEmail = () => { seq += 1; return `inscrit-${seq}@test.local`; };
const form      = (email, extra = {}) => ({ name: 'Nouveau Client', email, password: PASSWORD, country: 'GN', language: 'fr', ...extra });
const signup    = (body) => request(app).post('/api/auth/register').send(body);
const confirm   = (verificationId, code) => request(app).post('/api/auth/verify-email').send({ verificationId, code });
const signin    = (email, password = PASSWORD) => request(app).post('/api/auth/login').send({ email, password });
const lastCode  = () => sendEmailVerification.mock.calls.at(-1)[1];
const wrong     = (code) => (code === '111111' ? '222222' : '111111');

// Fait « vieillir » la demande en attente de `sec` secondes.
async function agePending(email, sec) {
  const p = await PendingRegistration.findOne({ email }).lean();
  await PendingRegistration.updateOne({ email }, {
    $set: {
      codeSentAt:  new Date(p.codeSentAt.getTime() - sec * 1000),
      codeExpires: new Date(p.codeExpires.getTime() - sec * 1000),
    },
  });
}

beforeAll(async () => {
  await db.connect();
  await Promise.all([User.init(), PendingRegistration.init()]); // index uniques + TTL
});
afterAll(() => db.disconnect());
beforeEach(async () => {
  await db.clearAll();
  await configureSecurity(); // seuils de TEST : l'application n'en a aucun par défaut
  sendEmailVerification.mockClear();
});

describe('Inscription non confirmée', () => {
  test('aucun compte créé, seulement une demande en attente (mot de passe haché)', async () => {
    const email = nextEmail();
    const r = await signup(form(email));
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ emailVerificationRequired: true, resendIn: 60 });
    expect(r.body.verificationId).toMatch(/^[0-9a-f]{48}$/);
    expect(r.body.userId).toBeUndefined();

    expect(await User.countDocuments({ email })).toBe(0);

    const pending = await PendingRegistration.findOne({ email }).lean();
    expect(pending.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(pending.passwordHash).not.toContain(PASSWORD);
    expect(pending.codeHash).not.toBe(lastCode());
    expect(pending.tokenHash).not.toBe(r.body.verificationId);
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
    expect(lastCode()).toMatch(/^\d{6}$/);
  });

  test('adresse invalide ou mot de passe trop court : refusé, rien enregistré', async () => {
    const badEmail = await signup(form('exemple'));
    expect(badEmail.status).toBe(400);

    const short = await signup(form(nextEmail(), { password: '12345' }));
    expect(short.status).toBe(400);
    expect(short.body.message).not.toContain('12345');

    expect(await PendingRegistration.countDocuments()).toBe(0);
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  test('les demandes abandonnées sont effacées par MongoDB (index TTL, 1 h après le code)', async () => {
    const indexes = await PendingRegistration.collection.indexes();
    const ttl = indexes.find(i => i.key.codeExpires === 1);
    expect(ttl).toBeDefined();
    expect(ttl.expireAfterSeconds).toBe(3600);
  });

  test('connexion avant confirmation : message clair, seulement avec le bon mot de passe', async () => {
    const email = nextEmail();
    await signup(form(email));

    const good = await signin(email);
    expect(good.status).toBe(403);
    expect(good.body.code).toBe('EMAIL_NOT_VERIFIED');

    const bad = await signin(email, 'Mauvais123');
    expect(bad.status).toBe(401);
    expect(bad.body.message).toBe('Email ou mot de passe incorrect.');
  });
});

describe('Confirmation par code', () => {
  test('bon code : compte créé, connexion possible avec le mot de passe choisi', async () => {
    const email = nextEmail();
    const { body } = await signup(form(email));

    const r = await confirm(body.verificationId, lastCode());
    expect(r.status).toBe(201);
    expect(r.body.token).toEqual(expect.any(String));

    const user = await User.findOne({ email }).select('+password');
    expect(user).not.toBeNull();
    expect(user.isEmailVerified).toBe(true);
    expect(user.role).toBe('client');
    expect(await user.matchPassword(PASSWORD)).toBe(true); // pas haché deux fois
    expect(await PendingRegistration.countDocuments({ email })).toBe(0);

    const s = await signin(email); // mot de passe accepté → étape du code de connexion
    expect(s.status).toBe(202);
    expect(s.body.emailOtpRequired).toBe(true);
  });

  test('codes faux : 4, 3, 2, 1 essais restants, puis demande annulée sans compte', async () => {
    const email = nextEmail();
    const { body } = await signup(form(email));
    const good = lastCode();

    for (const left of [4, 3, 2, 1]) {
      const r = await confirm(body.verificationId, wrong(good));
      expect(r.status).toBe(400);
      expect(r.body.attemptsLeft).toBe(left);
    }
    const fifth = await confirm(body.verificationId, wrong(good));
    expect(fifth.status).toBe(400);
    expect(fifth.body.code).toBe('REGISTRATION_CANCELLED');

    const late = await confirm(body.verificationId, good);
    expect(late.status).toBe(400);
    expect(late.body.message).toBe(INVALID);
    expect(await User.countDocuments({ email })).toBe(0);
    expect(await PendingRegistration.countDocuments({ email })).toBe(0);
  });

  test('identifiant inconnu : refusé', async () => {
    await signup(form(nextEmail()));
    const r = await confirm('f'.repeat(48), lastCode());
    expect(r.status).toBe(400);
    expect(r.body.message).toBe(INVALID);
  });

  test('trois confirmations simultanées : un seul compte', async () => {
    const email = nextEmail();
    const { body } = await signup(form(email));
    const code = lastCode();

    const rs = await Promise.all([1, 2, 3].map(() => confirm(body.verificationId, code)));
    expect(rs.filter(r => r.status === 201)).toHaveLength(1);
    expect(await User.countDocuments({ email })).toBe(1);
  });
});

describe('Renvoyer le code', () => {
  test('moins de 60 s après : refusé avec le délai, pas de second email', async () => {
    const email = nextEmail();
    await signup(form(email));

    const again = await signup(form(email));
    expect(again.status).toBe(429);
    expect(again.body.resendIn).toBeGreaterThan(0);
    expect(again.body.resendIn).toBeLessThanOrEqual(60);
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  test('après 60 s : nouveau code et nouvel identifiant, les anciens ne marchent plus', async () => {
    const email = nextEmail();
    const first = await signup(form(email));
    const code1 = lastCode();
    await agePending(email, 61);

    const second = await signup(form(email));
    expect(second.status).toBe(202);
    const code2 = lastCode();
    expect(sendEmailVerification).toHaveBeenCalledTimes(2);

    expect((await confirm(first.body.verificationId, code2)).body.message).toBe(INVALID);
    if (code1 !== code2) { // 1 chance sur 900 000 qu'ils soient identiques
      expect((await confirm(second.body.verificationId, code1)).status).toBe(400);
    }
    expect((await confirm(second.body.verificationId, code2)).status).toBe(201);
  });

  test('un tiers qui réinscrit la même adresse ne peut pas imposer son mot de passe', async () => {
    const email  = nextEmail();
    const victim = await signup(form(email));
    const victimCode = lastCode();
    await agePending(email, 61);

    const attacker = await signup(form(email, { password: 'Pirate123' }));
    expect(attacker.status).toBe(202); // le nouveau code part dans la boîte de la victime

    // La victime tape son code avec son ancien identifiant : refusé, aucun compte au mot de passe du tiers.
    expect((await confirm(victim.body.verificationId, victimCode)).status).toBe(400);
    // Le tiers n'a pas le nouveau code (il est dans la boîte de la victime).
    expect((await confirm(attacker.body.verificationId, victimCode === '123456' ? '654321' : '123456')).status).toBe(400);
    expect(await User.countDocuments({ email })).toBe(0);
  });

  test('double clic sur « S\'inscrire » : un seul email', async () => {
    const email = nextEmail();
    const rs = await Promise.all([1, 2, 3].map(() => signup(form(email))));
    expect(rs.filter(r => r.status === 202)).toHaveLength(1);
    expect(rs.filter(r => r.status === 429)).toHaveLength(2);
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
  });
});

describe('Comptes existants', () => {
  test('compte actif d\'avant la vérification par code : même réponse qu\'une nouvelle adresse, le titulaire est prévenu, compte intact', async () => {
    const email = nextEmail();
    await User.create({ name: 'Ancien client', email, password: 'Ancien123', role: 'client' });

    const r = await signup(form(email));
    expect(r.status).toBe(202); // une réponse différente dirait qui est client
    expect(sendAccountExists).toHaveBeenCalledTimes(1);
    expect(sendEmailVerification).not.toHaveBeenCalled();

    const user = await User.findOne({ email }).select('+password');
    expect(await user.matchPassword('Ancien123')).toBe(true);
    expect((await signin(email, 'Ancien123')).status).toBe(202); // se connecte normalement
  });

  test('ancien compte jamais confirmé : message clair, réinscription qui complète le même compte', async () => {
    const email = nextEmail();
    const old = await User.create({
      name: 'Jamais confirmé', email, password: 'Ancien123', role: 'client',
      isEmailVerified: false, emailVerifyCode: 'ancien-code', emailVerifyExpires: new Date(Date.now() - 60000),
    });

    const before = await signin(email, 'Ancien123');
    expect(before.status).toBe(403); // avant : « Email ou mot de passe incorrect. »
    expect(before.body.code).toBe('EMAIL_NOT_VERIFIED');

    const { body } = await signup(form(email));
    expect((await confirm(body.verificationId, lastCode())).status).toBe(201);

    const users = await User.find({ email }).select('+password +emailVerifyCode');
    expect(users).toHaveLength(1);
    expect(String(users[0]._id)).toBe(String(old._id));
    expect(users[0].isEmailVerified).toBe(true);
    expect(users[0].emailVerifyCode).toBeNull();
    expect(await users[0].matchPassword(PASSWORD)).toBe(true);
    expect(await users[0].matchPassword('Ancien123')).toBe(false);
  });
});
