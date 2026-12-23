'use strict';
// Seuils de sécurité des comptes en base (services/accountSecurity.js) : première version lue dans les variables du
// serveur, aucune valeur de secours, application immédiate à la connexion et aux actions sensibles, modification par
// un admin (aperçu, motif, code 2FA, journal, alerte). Chaque test verrouille une règle.

const otplib = require('otplib'); // __mocks__/otplib.js : le seul code juste est 123456
const openShop = require('../helpers/shop');
const { TEST_SECURITY, configureSecurity } = require('../helpers/security');
const security = require('../../services/accountSecurity');

const { api, M, account } = openShop();

const PASSWORD = 'MotDePasse#2026';
const CODE = '123456';
const withTwoFactor = { twoFactorEnabled: true, twoFactorSecret: 'SECRET' };
const ENV = Object.freeze({ SECURITY_MAX_FAILED_ATTEMPTS: '6', SECURITY_LOCK_MINUTES: '20', SECURITY_TOTP_TOLERANCE_SECONDS: '15' });

const login = (who, body = {}) => api('POST', '/api/auth/login', { body: { email: who.email, password: PASSWORD, ...body } });
const wrongLogin = (who) => login(who, { password: 'Faux#MotDePasse1' });
const lockState = (who) => M('User').findById(who.id).select('+failedLoginAttempts +lockUntil +lastTotpStep').lean();
const postRate = (as, code = CODE) => api('POST', '/api/admin/finance/rates', { as, body: { currency: 'USD', rateGnf: 10_100, code } });
const save = (as, body) => api('POST', '/api/admin/security/settings', {
  as, body: { code: CODE, confirm: true, reason: 'Durcissement validé', expectedVersion: 1, ...body },
});
const versions = () => M('SecuritySettings').countDocuments();
// Sans passer par le modèle (immuable) : une base vidée ou abîmée à la main.
const wipeVersions = () => M('SecuritySettings').collection.deleteMany({});
const rawVersion = (doc) => M('SecuritySettings').collection.insertOne({
  origin: 'environment', reason: 'Saisie à la main', createdBy: null, previousVersion: null, createdAt: new Date(), ...doc,
});
const refusal = (promise) => promise.then(() => { throw new Error('refus attendu'); }, (err) => err);

describe('premier démarrage : version 1 lue dans les variables du serveur, puis la base fait foi', () => {
  test('base vide, variables absentes : refus de démarrer, chaque variable manquante nommée, rien d\'écrit', async () => {
    await wipeVersions();
    const err = await refusal(security.bootstrapAccountSecurity({}));
    expect(err).toMatchObject({ name: 'SecurityRefused', code: 'SECURITY_NOT_CONFIGURED' });
    expect(err.extra.problems).toHaveLength(3);
    for (const name of Object.values(security.ENV_NAMES)) expect(err.extra.problems.join('\n')).toContain(name);
    expect(await versions()).toBe(0);
  });

  test.each([
    ['décimal', { SECURITY_MAX_FAILED_ATTEMPTS: '5.5' }, 'SECURITY_MAX_FAILED_ATTEMPTS'],
    ['négatif', { SECURITY_LOCK_MINUTES: '-15' }, 'SECURITY_LOCK_MINUTES'],
    ['espace parasite', { SECURITY_LOCK_MINUTES: '15 ' }, 'SECURITY_LOCK_MINUTES'],
    ['texte', { SECURITY_TOTP_TOLERANCE_SECONDS: 'trente' }, 'SECURITY_TOTP_TOLERANCE_SECONDS'],
    ['vide', { SECURITY_TOTP_TOLERANCE_SECONDS: '' }, 'SECURITY_TOTP_TOLERANCE_SECONDS'],
    ['zéro essai', { SECURITY_MAX_FAILED_ATTEMPTS: '0' }, 'SECURITY_MAX_FAILED_ATTEMPTS'],
    ['plus de 100 essais (NIST SP 800-63B)', { SECURITY_MAX_FAILED_ATTEMPTS: '101' }, 'SECURITY_MAX_FAILED_ATTEMPTS'],
    ['blocage nul', { SECURITY_LOCK_MINUTES: '0' }, 'SECURITY_LOCK_MINUTES'],
    ['tolérance de plus d\'un pas (RFC 6238)', { SECURITY_TOTP_TOLERANCE_SECONDS: '31' }, 'SECURITY_TOTP_TOLERANCE_SECONDS'],
    ['nombre géant', { SECURITY_LOCK_MINUTES: '99999999999999999999' }, 'SECURITY_LOCK_MINUTES'],
  ])('variable invalide (%s) : refus de démarrer, rien d\'écrit', async (_, override, name) => {
    await wipeVersions();
    const err = await refusal(security.bootstrapAccountSecurity({ ...ENV, ...override }));
    expect(err.code).toBe('SECURITY_NOT_CONFIGURED');
    expect(err.extra.problems).toHaveLength(1);
    expect(err.extra.problems[0]).toContain(name);
    expect(await versions()).toBe(0);
  });

  test('variables valides : version 1 enregistrée telle quelle ; ensuite les variables sont ignorées', async () => {
    await wipeVersions();
    const first = await security.bootstrapAccountSecurity(ENV);
    expect(first).toMatchObject({
      created: true,
      settings: { version: 1, origin: 'environment', values: { maxFailedAttempts: 6, lockMinutes: 20, totpToleranceSeconds: 15 } },
    });

    const again = await security.bootstrapAccountSecurity({ ...ENV, SECURITY_LOCK_MINUTES: '1' });
    expect(again).toMatchObject({ created: false, ignoredEnv: Object.values(security.ENV_NAMES), settings: { version: 1 } });
    expect(again.settings.values.lockMinutes).toBe(20);
    expect(await security.bootstrapAccountSecurity({})).toMatchObject({ created: false, ignoredEnv: [] }); // la base suffit
    expect(await versions()).toBe(1);
  });

  test('démarrages simultanés : une seule version 1', async () => {
    await wipeVersions();
    const results = await Promise.all(Array.from({ length: 5 }, () => security.bootstrapAccountSecurity(ENV)));
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(results.every((r) => r.settings.version === 1)).toBe(true);
    expect(await versions()).toBe(1);
  });

  test('version la plus récente abîmée en base : refus de démarrer, sauf à la remplacer par les variables', async () => {
    await wipeVersions();
    await rawVersion({ version: 1, values: { maxFailedAttempts: 0, lockMinutes: 15, totpToleranceSeconds: 30 } });
    const err = await refusal(security.bootstrapAccountSecurity({}));
    expect(err.code).toBe('SECURITY_NOT_CONFIGURED');
    expect(err.message).toMatch(/version 1 des seuils de sécurité en base est invalide/);

    const repaired = await security.bootstrapAccountSecurity(ENV);
    expect(repaired).toMatchObject({ created: true, settings: { version: 2, origin: 'environment', previousVersion: 1 } });
  });
});

describe('aucune valeur de secours : sans seuils valides en base, ni connexion ni confirmation', () => {
  test('aucune version : connexion refusée avant toute lecture du compte, action sensible refusée sans consommer le code', async () => {
    const admin = await account('admin', withTwoFactor);
    await wipeVersions();
    const findUser = jest.spyOn(M('User'), 'findOne');
    try {
      const r = await login(admin);
      expect([r.status, r.body.code]).toEqual([503, 'SECURITY_NOT_CONFIGURED']);
      expect(findUser).not.toHaveBeenCalled();
    } finally {
      findUser.mockRestore();
    }

    const rate = await postRate(admin);
    expect([rate.status, rate.body.code]).toEqual([503, 'SECURITY_NOT_CONFIGURED']);
    const state = await lockState(admin);
    expect([state.failedLoginAttempts, state.lastTotpStep ?? null]).toEqual([0, null]);
    expect(await M('ExchangeRate').countDocuments({ rateGnf: 10_100 })).toBe(0);
  });

  test('version abîmée en base (posée à la main) : même refus', async () => {
    const client = await account('client');
    await wipeVersions();
    await rawVersion({ version: 1, values: { maxFailedAttempts: 5, lockMinutes: 15, totpToleranceSeconds: 600 } });
    const r = await login(client);
    expect([r.status, r.body.code]).toEqual([503, 'SECURITY_NOT_CONFIGURED']);
  });
});

describe('les seuils en base s\'appliquent aussitôt, sans redémarrage', () => {
  test('nombre d\'échecs et durée du blocage : ceux de la version en vigueur', async () => {
    const client = await account('client');
    await configureSecurity({ maxFailedAttempts: 2, lockMinutes: 3 });
    expect((await wrongLogin(client)).status).toBe(401);
    expect((await wrongLogin(client)).status).toBe(401);
    const locked = await login(client);
    expect([locked.status, locked.body.code]).toEqual([423, 'ACCOUNT_LOCKED']);

    const { failedLoginAttempts, lockUntil } = await lockState(client);
    const minutes = (new Date(lockUntil).getTime() - Date.now()) / 60_000;
    expect(failedLoginAttempts).toBe(2);
    expect(minutes).toBeGreaterThan(2.5);
    expect(minutes).toBeLessThanOrEqual(3);
  });

  test('une nouvelle version vaut dès la tentative suivante', async () => {
    const client = await account('client');
    expect((await wrongLogin(client)).status).toBe(401); // 1er échec sur 5
    await configureSecurity({ maxFailedAttempts: 2 });
    expect((await wrongLogin(client)).status).toBe(401); // 2e échec : seuil de la nouvelle version atteint
    expect((await login(client)).status).toBe(423);
  });

  test('code de l\'application faux à la connexion : blocage annoncé avec la durée en base', async () => {
    const admin = await account('admin', withTwoFactor);
    await configureSecurity({ maxFailedAttempts: 1, lockMinutes: 7 });
    const r = await login(admin, { twoFactorCode: '000000' });
    expect([r.status, r.body.code]).toEqual([423, 'ACCOUNT_LOCKED']);
    expect(r.body.message).toMatch(/7 minute/);
  });

  test('action sensible : codes faux comptés et blocage selon la version en vigueur', async () => {
    const admin = await account('admin', withTwoFactor);
    await configureSecurity({ maxFailedAttempts: 2, lockMinutes: 9 });
    const first = await postRate(admin, '000000');
    expect([first.status, first.body.code]).toEqual([403, 'TWO_FACTOR_INVALID']);
    expect(first.body.message).toMatch(/1 tentative/);
    const second = await postRate(admin, '000000');
    expect([second.status, second.body.code]).toEqual([423, 'ACCOUNT_LOCKED']);
    expect(second.body.message).toMatch(/9 minute/);
  });

  test('tolérance d\'horloge transmise telle quelle à la vérification : connexion et action sensible', async () => {
    const admin = await account('admin', withTwoFactor);
    await configureSecurity({ totpToleranceSeconds: 12 });
    const verify = jest.spyOn(otplib, 'verify');
    try {
      expect((await login(admin, { twoFactorCode: CODE })).status).toBe(200);
      expect((await postRate(admin)).status).toBe(201);
      expect(verify.mock.calls.map(([args]) => args.epochTolerance)).toEqual([12, 12]);
    } finally {
      verify.mockRestore();
    }
  });
});

describe('modification par un admin : aperçu, motif, code 2FA, nouvelle version, alerte', () => {
  test('lecture réservée aux admins : version, historique, libellés, unités et bornes des normes', async () => {
    const client = await account('client');
    expect((await api('GET', '/api/admin/security/settings', { as: client })).status).toBe(403);

    const admin = await account('admin');
    const r = await api('GET', '/api/admin/security/settings', { as: admin });
    expect(r.status).toBe(200);
    expect(r.body.data.current).toMatchObject({ version: 1, values: TEST_SECURITY });
    expect(r.body.data.history).toHaveLength(1);
    expect(r.body.data.labels).toEqual(security.LABELS);
    expect(r.body.data.limits).toMatchObject({ maxFailedAttempts: { min: 1, max: 100 }, lockMinutes: { min: 1 }, totpToleranceSeconds: { min: 0, max: 30 } });
  });

  test.each([
    ['texte au lieu d\'un nombre', { ...TEST_SECURITY, lockMinutes: '15' }, 'lockMinutes'],
    ['décimal', { ...TEST_SECURITY, maxFailedAttempts: 5.5 }, 'maxFailedAttempts'],
    ['valeur manquante', { maxFailedAttempts: 5, lockMinutes: 15 }, 'totpToleranceSeconds'],
    ['paramètre inconnu', { ...TEST_SECURITY, bcryptRounds: 12 }, 'bcryptRounds'],
    ['zéro essai', { ...TEST_SECURITY, maxFailedAttempts: 0 }, 'maxFailedAttempts'],
    ['plus de 100 essais (NIST SP 800-63B)', { ...TEST_SECURITY, maxFailedAttempts: 101 }, 'maxFailedAttempts'],
    ['blocage nul', { ...TEST_SECURITY, lockMinutes: 0 }, 'lockMinutes'],
    ['blocage hors calendrier', { ...TEST_SECURITY, lockMinutes: 1e12 }, 'lockMinutes'],
    ['tolérance négative', { ...TEST_SECURITY, totpToleranceSeconds: -1 }, 'totpToleranceSeconds'],
    ['tolérance de plus d\'un pas (RFC 6238)', { ...TEST_SECURITY, totpToleranceSeconds: 31 }, 'totpToleranceSeconds'],
  ])('valeurs refusées (%s) : 400, rien d\'écrit, code 2FA ni consommé ni compté', async (_, values, key) => {
    const admin = await account('admin', withTwoFactor);
    const r = await save(admin, { values });
    expect([r.status, r.body.code]).toEqual([400, 'INVALID_SETTINGS']);
    expect(r.body.errors).toHaveProperty(key);
    expect(await versions()).toBe(1);
    const state = await lockState(admin);
    expect([state.failedLoginAttempts, state.lastTotpStep ?? null]).toEqual([0, null]);
  });

  test('motif absent, version périmée, rien de changé, confirmation absente : refus sans consommer le code', async () => {
    const admin = await account('admin', withTwoFactor);
    const values = { ...TEST_SECURITY, maxFailedAttempts: 4 };
    expect((await save(admin, { values, reason: '  ' })).body.code).toBe('REASON_REQUIRED');
    expect((await save(admin, { values, expectedVersion: 0 })).body.code).toBe('SETTINGS_CHANGED');
    expect((await save(admin, { values: TEST_SECURITY })).body.code).toBe('NO_CHANGE');

    const unconfirmed = await save(admin, { values, confirm: undefined });
    expect([unconfirmed.status, unconfirmed.body.code]).toEqual([409, 'CONFIRMATION_REQUIRED']);
    expect(unconfirmed.body.changes).toEqual([
      { key: 'maxFailedAttempts', label: security.LABELS.maxFailedAttempts, before: 5, after: 4, weakens: false },
    ]);
    expect(await versions()).toBe(1);
    expect((await lockState(admin)).lastTotpStep ?? null).toBeNull();
  });

  test('aperçu : changements et sens de chacun (la protection baisse ou non), sans rien écrire', async () => {
    const admin = await account('admin');
    const r = await api('POST', '/api/admin/security/settings/preview', {
      as: admin, body: { values: { maxFailedAttempts: 10, lockMinutes: 30, totpToleranceSeconds: 0 } },
    });
    expect(r.status).toBe(200);
    expect(r.body.data.changes.map(({ key, weakens }) => [key, weakens])).toEqual([
      ['maxFailedAttempts', true], ['lockMinutes', false], ['totpToleranceSeconds', false],
    ]);
    expect(await versions()).toBe(1);
  });

  test('code 2FA faux : refusé et compté avec le seuil en base, rien d\'enregistré', async () => {
    const admin = await account('admin', withTwoFactor);
    await configureSecurity({ maxFailedAttempts: 2 }); // version 2
    const body = { values: { ...TEST_SECURITY, maxFailedAttempts: 3 }, expectedVersion: 2, code: '000000' };
    expect((await save(admin, body)).body.code).toBe('TWO_FACTOR_INVALID');
    expect((await save(admin, body)).body.code).toBe('ACCOUNT_LOCKED');
    expect(await versions()).toBe(2);
  });

  test('enregistrement : version signée, journal, alerte à tous les admins, renforcée si la protection baisse', async () => {
    const admin = await account('admin', withTwoFactor);
    const other = await account('admin');

    const hardened = await save(admin, { values: { ...TEST_SECURITY, maxFailedAttempts: 3 } });
    expect(hardened.status).toBe(201);
    expect(hardened.body.data.settings).toMatchObject({
      version: 2, origin: 'admin', previousVersion: 1, values: { ...TEST_SECURITY, maxFailedAttempts: 3 },
    });
    expect(String((await M('SecuritySettings').findOne({ version: 2 }).lean()).createdBy)).toBe(admin.id);
    expect(await M('ActivityLog').countDocuments({ action: 'SECURITY_SETTINGS_CHANGED' })).toBe(1);
    const notice = (await other.notices()).find((n) => /Seuils de sécurité/.test(n.title));
    expect(notice).toMatchObject({ title: '🔐 Seuils de sécurité des comptes modifiés', type: 'warning' });
    expect(notice.message).toContain('Échecs avant blocage du compte : 5 → 3 essai(s)');
    expect(notice.message).toContain('Durcissement validé');

    const weakened = await save(admin, { values: { ...TEST_SECURITY, maxFailedAttempts: 3, lockMinutes: 5 }, expectedVersion: 2 });
    expect(weakened.status).toBe(201);
    const alert = (await other.notices()).find((n) => /affaiblis/.test(n.title));
    expect(alert).toMatchObject({ type: 'error' });
    expect(alert.message).toMatch(/protection des comptes baisse/);

    // La version 3 s'applique aussitôt : 3 échecs bloquent, 5 minutes.
    const client = await account('client');
    for (let i = 0; i < 3; i += 1) expect((await wrongLogin(client)).status).toBe(401);
    expect((await login(client)).status).toBe(423);
  });

  test('deux enregistrements simultanés depuis la même version : un seul passe', async () => {
    await M('SecuritySettings').init(); // index unique sur la version, comme au démarrage du serveur
    const first = await account('admin', withTwoFactor);
    const second = await account('admin', withTwoFactor);
    const results = await Promise.all([
      save(first, { values: { ...TEST_SECURITY, maxFailedAttempts: 3 } }),
      save(second, { values: { ...TEST_SECURITY, maxFailedAttempts: 4 } }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await versions()).toBe(2);
  });

  test('une version ne se modifie ni ne se supprime', async () => {
    await expect(M('SecuritySettings').updateOne({ version: 1 }, { $set: { 'values.maxFailedAttempts': 100 } })).rejects.toThrow(/ne se modifie pas/);
    await expect(M('SecuritySettings').deleteMany({})).rejects.toThrow(/ne se modifie pas/);
    expect(await versions()).toBe(1);
  });

  test('la première version ne vient jamais de l\'administration', async () => {
    const admin = await account('admin', withTwoFactor);
    await wipeVersions();
    const r = await save(admin, { values: TEST_SECURITY, expectedVersion: null });
    expect([r.status, r.body.code]).toEqual([503, 'SECURITY_NOT_CONFIGURED']);
    expect(await versions()).toBe(0);
  });
});
