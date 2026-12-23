'use strict';
// Connexion avec code reçu par email : 5 essais puis blocage 15 min, renvoi limité à 1 / 60 s.
const express = require('express');
const request = require('supertest');

// otplib est publié en ESM (non chargeable sous Jest) ; l'email et le journal sont simulés :
// aucun vrai email n'est envoyé, le code est lu dans les appels du faux sendEmailOTP.
jest.mock('otplib', () => ({ generateSecret: jest.fn(), generateURI: jest.fn(), verify: jest.fn() }));
jest.mock('../../utils/sendEmail', () => ({
  sendWelcome:           jest.fn(),
  sendEmailVerification: jest.fn(),
  sendEmailOTP:          jest.fn().mockResolvedValue(undefined),
  sendAccountExists:     jest.fn().mockResolvedValue(undefined),
  sendPasswordReset:     jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../utils/activityLogger', () => ({ logActivity: jest.fn().mockResolvedValue(undefined) }));

const db   = require('../helpers/db');
const { configureSecurity, TEST_SECURITY } = require('../helpers/security');
const User = require('../../models/User');
const { verify } = require('otplib');
const { sendEmailOTP } = require('../../utils/sendEmail');
const { login, resetPassword } = require('../../controllers/authController');

const { catchAsyncErrors, errorHandler } = require('../../middleware/errors');

catchAsyncErrors();
const app = express();
app.use(express.json());
app.post('/api/auth/login', login);
app.post('/api/auth/reset-password', resetPassword);
app.use(errorHandler);

const PASSWORD = 'MotDePasse123!';
let seq = 0;

const post      = (body) => request(app).post('/api/auth/login').send(body);
const lastCode  = () => sendEmailOTP.mock.calls.at(-1)[1];
const wrongCode = (code) => (code === '111111' ? '222222' : '111111');
const state     = (email) => User.findOne({ email })
  .select('+failedLoginAttempts +lockUntil +emailOtpCode +emailOtpExpires').lean();

async function newAccount(role = 'client') {
  seq += 1;
  const email = `${role}-${seq}@test.local`;
  await User.create({ name: `${role} ${seq}`, email, password: PASSWORD, role, isEmailVerified: true });
  return { email, password: PASSWORD };
}

// Fait « vieillir » le code en place de `sec` secondes.
async function ageCode(email, sec) {
  const s = await state(email);
  await User.updateOne(
    { email },
    { $set: { emailOtpExpires: new Date(new Date(s.emailOtpExpires).getTime() - sec * 1000) } },
  );
}

beforeAll(() => db.connect());
afterAll(() => db.disconnect());
beforeEach(async () => {
  await db.clearAll();
  await configureSecurity(); // seuils de TEST : l'application n'en a aucun par défaut
  sendEmailOTP.mockClear();
});

describe.each(['client', 'admin'])('code par email (%s)', (role) => {
  test('codes faux : 4, 3, 2, 1 essais restants, puis blocage 15 min au 5e', async () => {
    const acc   = await newAccount(role);
    const first = await post(acc);
    expect(first.status).toBe(202);
    expect(first.body).toMatchObject({ emailOtpRequired: true, codeSent: true, resendIn: 60 });
    expect(sendEmailOTP).toHaveBeenCalledTimes(1);
    const bad = wrongCode(lastCode());

    for (const left of [4, 3, 2, 1]) {
      const r = await post({ ...acc, emailOtp: bad });
      expect(r.status).toBe(401);
      expect(r.body).toMatchObject({
        attemptsLeft: left,
        message: `Code incorrect. ${left} tentative(s) restante(s).`,
      });
    }

    const fifth = await post({ ...acc, emailOtp: bad });
    expect(fifth.status).toBe(423);
    expect(fifth.body.code).toBe('ACCOUNT_LOCKED');

    const s = await state(acc.email);
    expect(s.failedLoginAttempts).toBe(5);
    expect(new Date(s.lockUntil).getTime()).toBeGreaterThan(Date.now() + (TEST_SECURITY.lockMinutes - 1) * 60 * 1000);
    expect(s.emailOtpCode).toBeNull(); // le code est annulé : il faudra en redemander un
  });

  test('pendant le blocage : bon code et renvoi refusés, aucun email', async () => {
    const acc = await newAccount(role);
    await post(acc);
    const good = lastCode();
    for (let i = 0; i < 5; i += 1) await post({ ...acc, emailOtp: wrongCode(good) });
    sendEmailOTP.mockClear();

    const withGood = await post({ ...acc, emailOtp: good });
    expect(withGood.status).toBe(423);
    expect(withGood.body.code).toBe('ACCOUNT_LOCKED');

    const resend = await post(acc);
    expect(resend.status).toBe(423);
    expect(sendEmailOTP).not.toHaveBeenCalled();
  });

  test('bon code après 2 erreurs : connexion, compteur remis à zéro', async () => {
    const acc = await newAccount(role);
    await post(acc);
    const good = lastCode();
    await post({ ...acc, emailOtp: wrongCode(good) });
    await post({ ...acc, emailOtp: wrongCode(good) });

    const ok = await post({ ...acc, emailOtp: good });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toEqual(expect.any(String));

    const s = await state(acc.email);
    expect(s.failedLoginAttempts).toBe(0);
    expect(s.emailOtpCode).toBeNull();
  });
});

describe.each(['client', 'admin'])('2FA actif : « Confirmer par email » (%s)', (role) => {
  let acc;
  beforeEach(async () => {
    acc = await newAccount(role);
    await User.updateOne({ email: acc.email }, { $set: { twoFactorEnabled: true, twoFactorSecret: 'SECRET' } });
    verify.mockImplementation(async ({ token }) => ({ valid: token === '654321' })); // code de l'application
  });
  const ask = () => post({ ...acc, sendEmailCode: true });

  test('aucun email sans demande explicite, ni avec un mauvais mot de passe', async () => {
    for (const extra of [{}, { sendEmailCode: 'true' }, { sendEmailCode: { $ne: null } }]) {
      const r = await post({ ...acc, ...extra });
      expect([r.status, r.body]).toEqual([202, { twoFactorRequired: true }]);
    }
    expect((await post({ ...acc, password: 'MauvaisMotDePasse', sendEmailCode: true })).status).toBe(401);
    expect((await post({ ...acc, emailOtp: '123456' })).status).toBe(400); // aucun code demandé
    expect(sendEmailOTP).not.toHaveBeenCalled();
  });

  test('email demandé : code envoyé, bon code accepté une seule fois, application toujours acceptée', async () => {
    expect((await ask()).body).toMatchObject({ emailOtpRequired: true, codeSent: true, resendIn: 60 });
    expect((await ask()).body).toMatchObject({ codeSent: false }); // deux clics : un seul email
    expect(sendEmailOTP).toHaveBeenCalledTimes(1);
    const r = await post({ ...acc, emailOtp: lastCode() });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeTruthy();
    expect((await post({ ...acc, emailOtp: lastCode() })).status).toBe(400);
    expect((await post({ ...acc, twoFactorCode: '654321' })).status).toBe(200);
  });

  test('essais communs aux deux codes : 5 en tout, puis blocage', async () => {
    await ask();
    const bad = wrongCode(lastCode());
    const statuses = [];
    for (const body of [{ twoFactorCode: '000000' }, { emailOtp: bad }, { twoFactorCode: '000000' }, { emailOtp: bad }, { emailOtp: bad }]) {
      statuses.push((await post({ ...acc, ...body })).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 423]);
    expect((await post({ ...acc, emailOtp: lastCode() })).status).toBe(423);
  });

  test('après « mot de passe oublié », la boîte mail seule ne suffit pas : application exigée une fois', async () => {
    const token = 'a'.repeat(64);
    const hash = require('crypto').createHash('sha256').update(token).digest('hex');
    await ask();
    const sentBefore = lastCode();
    await User.updateOne({ email: acc.email }, { $set: { resetTokenHash: hash, resetExpires: new Date(Date.now() + 60000) } });
    acc.password = 'NouveauMotDePasse1!';
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: acc.password })).status).toBe(200);

    sendEmailOTP.mockClear();
    for (const r of [await ask(), await post({ ...acc, emailOtp: sentBefore })]) expect([r.status, r.body.code]).toEqual([403, 'APP_CODE_ONLY']);
    expect(sendEmailOTP).not.toHaveBeenCalled();

    expect((await post({ ...acc, twoFactorCode: '654321' })).status).toBe(200);
    expect((await ask()).body).toMatchObject({ emailOtpRequired: true, codeSent: true });
    expect((await post({ ...acc, emailOtp: lastCode() })).status).toBe(200);
  });
});

describe('Renvoyer un code', () => {
  test('moins de 60 s après : pas de nouvel email, le premier code reste valable', async () => {
    const acc = await newAccount();
    await post(acc);
    const first = lastCode();

    const again = await post(acc);
    expect(again.status).toBe(202);
    expect(again.body.codeSent).toBe(false);
    expect(again.body.resendIn).toBeGreaterThan(0);
    expect(again.body.resendIn).toBeLessThanOrEqual(60);
    expect(sendEmailOTP).toHaveBeenCalledTimes(1);

    expect((await post({ ...acc, emailOtp: first })).status).toBe(200);
  });

  test('après 60 s : nouveau code, l\'ancien est refusé, le renvoi ne rend pas les essais', async () => {
    const acc = await newAccount();
    await post(acc);
    const old = lastCode();
    await post({ ...acc, emailOtp: wrongCode(old) }); // 1 erreur
    await ageCode(acc.email, 61);

    const r = await post(acc);
    expect(r.body).toMatchObject({ emailOtpRequired: true, codeSent: true, resendIn: 60 });
    expect(sendEmailOTP).toHaveBeenCalledTimes(2);

    const fresh = lastCode();
    // Codes aléatoires : 1 chance sur 900 000 que le nouveau soit identique à l'ancien.
    const stale = await post({ ...acc, emailOtp: fresh === old ? wrongCode(fresh) : old });
    expect(stale.status).toBe(401);
    expect(stale.body.attemptsLeft).toBe(3); // 2 erreurs au total, pas de remise à 5

    expect((await post({ ...acc, emailOtp: fresh })).status).toBe(200);
  });

  test('code expiré : message qui indique le bouton, renvoi possible tout de suite', async () => {
    const acc = await newAccount();
    await post(acc);
    const code = lastCode();
    await ageCode(acc.email, 15 * 60 + 1);

    const r = await post({ ...acc, emailOtp: code });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/Renvoyer un code/);

    const resend = await post(acc);
    expect(resend.body.codeSent).toBe(true);
  });

  test('trois clics simultanés sur « Renvoyer » : un seul email', async () => {
    const acc = await newAccount();
    await post(acc);
    await ageCode(acc.email, 61);
    sendEmailOTP.mockClear();

    const rs = await Promise.all([post(acc), post(acc), post(acc)]);
    expect(rs.every(r => r.status === 202)).toBe(true);
    expect(sendEmailOTP).toHaveBeenCalledTimes(1);
    expect(rs.filter(r => r.body.codeSent)).toHaveLength(1);
  });
});

describe('Envoi de l\'email', () => {
  test('la réponse n\'attend pas Gmail (envoi qui ne finit jamais)', async () => {
    const acc = await newAccount();
    sendEmailOTP.mockImplementationOnce(() => new Promise(() => {}));
    const start = Date.now();

    const r = await post(acc);
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ emailOtpRequired: true, codeSent: true });
    expect(Date.now() - start).toBeLessThan(5000); // le navigateur abandonne à 10 s
  });

  test('Gmail en panne : le modal s\'affiche quand même, le serveur ne plante pas', async () => {
    const acc = await newAccount();
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    sendEmailOTP.mockImplementationOnce(() => Promise.reject(new Error('SMTP KO')));

    const r = await post(acc);
    expect(r.status).toBe(202);
    await new Promise(resolve => setImmediate(resolve));
    expect(spy).toHaveBeenCalledWith('[EMAIL] Code de connexion :', 'SMTP KO');
    spy.mockRestore();
  });
});

describe('Blocage', () => {
  test('8 codes faux envoyés en même temps : exactement 4 refus simples, puis blocage', async () => {
    const acc = await newAccount();
    await post(acc);
    const bad = wrongCode(lastCode());

    const rs = await Promise.all(Array.from({ length: 8 }, () => post({ ...acc, emailOtp: bad })));
    expect(rs.filter(r => r.status === 401)).toHaveLength(4);
    expect(rs.filter(r => r.status === 423)).toHaveLength(4);

    const s = await state(acc.email);
    expect(s.failedLoginAttempts).toBeGreaterThanOrEqual(5);
    expect(s.lockUntil).not.toBeNull();
  });

  test('après les 15 min : 5 nouveaux essais (et non un seul)', async () => {
    const acc = await newAccount();
    await post(acc);
    const bad = wrongCode(lastCode());
    for (let i = 0; i < 5; i += 1) await post({ ...acc, emailOtp: bad });
    await User.updateOne({ email: acc.email }, { $set: { lockUntil: new Date(Date.now() - 1000) } });

    const resend = await post(acc);
    expect(resend.body).toMatchObject({ emailOtpRequired: true, codeSent: true });

    const r = await post({ ...acc, emailOtp: wrongCode(lastCode()) });
    expect(r.status).toBe(401);
    expect(r.body.attemptsLeft).toBe(4);
  });

  test('mot de passe faux : comportement inchangé (401, message neutre, aucun email)', async () => {
    const acc = await newAccount();
    const r = await post({ ...acc, password: 'mauvais-mot-de-passe' });
    expect(r.status).toBe(401);
    expect(r.body.message).toBe('Email ou mot de passe incorrect.');
    expect(sendEmailOTP).not.toHaveBeenCalled();
  });
});
