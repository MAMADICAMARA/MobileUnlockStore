'use strict';
// Inscription, connexion, mot de passe, profil et double authentification.
// Les erreurs imprévues remontent au gestionnaire central (middleware/errors.js).

const crypto = require('crypto');
const bcrypt = require('bcrypt');
const otplib = require('otplib'); // verify appelé via le module, comme dans utils/totp.js : remplaçable dans les tests
const QRCode = require('qrcode');
const User = require('../models/User');
const PendingRegistration = require('../models/PendingRegistration');
const { logActivity } = require('../utils/activityLogger');
const { signSession } = require('../utils/session');
const { BadRequest, text } = require('../utils/input');
const { sendWelcome, sendEmailOTP, sendEmailVerification, sendAccountExists, sendPasswordReset } = require('../utils/sendEmail');

const MINUTE = 60 * 1000;
const CODE_TTL_MS = 15 * MINUTE;             // codes reçus par e-mail (inscription et connexion)
const RESEND_MS = MINUTE;                    // un e-mail de code ou de lien au plus par minute et par adresse
const RESET_TTL_MS = 30 * MINUTE;            // lien « mot de passe oublié »
const ADMIN_INACTIVITY_MS = 8 * 60 * MINUTE; // au-delà, un admin reçoit un code
// Échecs avant blocage, durée du blocage et tolérance des codes de l'application : seuils en base, relus à chaque
// connexion et communs aux actions sensibles (services/accountSecurity.js, utils/totp.js). Absents → connexion refusée.
const { requireAccountSecurity } = require('../services/accountSecurity');
const MAX_VERIFY_ATTEMPTS = 5;
const BCRYPT_ROUNDS = 12;

const BAD_LOGIN = 'Email ou mot de passe incorrect.';
const EMAIL_TAKEN = 'Cet email est déjà utilisé.';
const INVALID_PENDING = "Demande d'inscription introuvable ou expirée. Recommencez l'inscription.";
const UNCONFIRMED = "Votre inscription n'a pas été confirmée. Consultez l'email reçu, ou inscrivez-vous à nouveau pour recevoir un nouveau code.";
const INVALID_RESET = 'Ce lien est invalide ou expiré. Demandez-en un nouveau.';
const APP_CODE_ONLY = "Votre mot de passe vient d'être réinitialisé par email : pour cette connexion, utilisez le code de votre application.";

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const sixDigits = () => String(crypto.randomInt(100000, 1000000));
const secondsLeft = (until) => Math.max(1, Math.ceil((until - Date.now()) / 1000));
const inBackground = (label, promise) => Promise.resolve(promise).catch((err) => console.error(`[EMAIL] ${label} :`, err.message));
const log = (req, user, action, category, status = 'success', details = {}) => logActivity({
  userId: user._id, userEmail: user.email, userName: user.name, action, category, details, req, status,
});

// Comparée quand l'adresse est inconnue : la réponse prend le même temps que pour un vrai compte.
const NO_ACCOUNT_HASH = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), BCRYPT_ROUNDS);

const readEmail = (value) => text(value, 'Email', { max: 254 }).toLowerCase();

function readPassword(value, label = 'Mot de passe') {
  if (value === undefined || value === null || value === '') throw new BadRequest(`${label} requis.`);
  if (typeof value !== 'string') throw new BadRequest(`${label} : texte attendu.`);
  if (value.length < 6) throw new BadRequest(`${label} trop court (6 caractères minimum).`);
  if (Buffer.byteLength(value) > 72) throw new BadRequest(`${label} trop long (72 caractères maximum).`);
  return value;
}

/** Code à 6 chiffres saisi par la personne, ou null si ce n'en est pas un. */
function readCode(value) {
  const code = typeof value === 'number' ? String(value) : value;
  return typeof code === 'string' && /^\d{6}$/.test(code.trim()) ? code.trim() : null;
}

/** @param {number} toleranceSeconds tolérance d'horloge en vigueur (seuils de sécurité en base), jamais devinée */
async function isTotpValid(code, secret, toleranceSeconds) {
  if (!Number.isSafeInteger(toleranceSeconds)) throw new Error('Tolérance des codes de l\'application inconnue.');
  const token = readCode(code);
  if (!token || !secret) return false;
  const { valid } = await otplib.verify({ token, secret, epochTolerance: toleranceSeconds });
  return valid === true;
}

const publicAccount = (user) => ({
  _id: user._id, name: user.name, email: user.email, role: user.role, balance: user.balance,
  country: user.country, language: user.language,
  isMaintenanceAllowed: user.isMaintenanceAllowed, twoFactorEnabled: user.twoFactorEnabled,
});

// ─── Inscription, étape 1 : demande en attente + e-mail ──────────────────────
// Aucun compte n'est créé ici : la demande s'efface seule si personne ne saisit le code.
// La réponse est la même que l'adresse ait déjà un compte ou non ; dans le premier cas,
// son propriétaire reçoit « vous avez déjà un compte » et le code attendu n'existe nulle part.

// Ancien compte créé avant les demandes en attente et jamais confirmé : seul cas où l'adresse peut être
// réinscrite. Les comptes antérieurs à la vérification (jamais confirmés MAIS sans code) sont actifs : intouchables.
const isUnconfirmedLegacy = (u) => Boolean(u) && u.isEmailVerified === false && Boolean(u.emailVerifyCode);

const register = async (req, res) => {
  const email = readEmail(req.body.email);
  const name = text(req.body.name, 'Nom', { max: 100 });
  if (!name || !email || !req.body.password) throw new BadRequest('Tous les champs sont requis.');
  const password = readPassword(req.body.password);
  const phone = text(req.body.phone, 'Téléphone', { max: 30 });
  const { country = 'GN', language = 'fr' } = req.body;

  // Mêmes règles que le futur compte, sans rien enregistrer.
  const draft = new User({ name, email, password, role: 'client', country, language, phone });
  await draft.validate();

  const now = Date.now();
  const recent = await PendingRegistration.findOne({ email }).select('codeSentAt').lean();
  if (recent && now - recent.codeSentAt.getTime() < RESEND_MS) {
    const wait = secondsLeft(recent.codeSentAt.getTime() + RESEND_MS);
    return res.status(429).json({ message: `Un code vient d'être envoyé. Patientez ${wait} s avant d'en demander un autre.`, resendIn: wait });
  }

  const existing = await User.findOne({ email }).select('name email language isEmailVerified +emailVerifyCode').lean();
  const taken = Boolean(existing) && !isUnconfirmedLegacy(existing);
  const code = sixDigits();
  const verificationId = crypto.randomBytes(24).toString('hex');
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  // Filtre sur codeSentAt + index unique sur l'email : deux envois simultanés → un seul passe.
  try {
    await PendingRegistration.findOneAndUpdate(
      { email, codeSentAt: { $lte: new Date(now - RESEND_MS) } },
      {
        $set: {
          name, passwordHash, phone, country: draft.country, language: draft.language,
          tokenHash: sha256(verificationId),
          codeHash: sha256(taken ? crypto.randomBytes(24).toString('hex') : code),
          codeExpires: new Date(now + CODE_TTL_MS),
          codeSentAt: new Date(now),
          attempts: 0,
        },
      },
      { upsert: true, setDefaultsOnInsert: true },
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
    return res.status(429).json({ message: "Un code vient d'être envoyé. Patientez une minute avant d'en demander un autre.", resendIn: RESEND_MS / 1000 });
  }

  inBackground('Inscription', taken ? sendAccountExists(existing) : sendEmailVerification({ email, name, language: draft.language }, code));
  return res.status(202).json({ emailVerificationRequired: true, verificationId, resendIn: RESEND_MS / 1000 });
};

// ─── Inscription, étape 2 : bon code → création du compte ───────────────────
const verifyEmail = async (req, res) => {
  const { verificationId, code } = req.body;
  if (typeof verificationId !== 'string' || !verificationId || !code) throw new BadRequest('Code de vérification requis.');

  const pending = await PendingRegistration.findOne({ tokenHash: sha256(verificationId) }).lean();
  if (!pending) throw new BadRequest(INVALID_PENDING);
  if (pending.codeExpires.getTime() < Date.now()) throw new BadRequest('Code expiré (15 min). Cliquez sur « Renvoyer le code ».');

  // Codes faux : 400 (et non 401, que le site traite comme une session expirée).
  if (sha256(readCode(code)) !== pending.codeHash) {
    const counted = await PendingRegistration.findByIdAndUpdate(pending._id, { $inc: { attempts: 1 } }, { returnDocument: 'after' }).lean();
    if (!counted) throw new BadRequest(INVALID_PENDING);
    if (counted.attempts >= MAX_VERIFY_ATTEMPTS) {
      await PendingRegistration.deleteOne({ _id: pending._id });
      throw new BadRequest("Trop de codes incorrects : l'inscription est annulée. Cliquez sur « Renvoyer le code » pour recommencer.", { code: 'REGISTRATION_CANCELLED' });
    }
    const left = MAX_VERIFY_ATTEMPTS - counted.attempts;
    return res.status(400).json({ message: `Code incorrect. ${left} tentative(s) restante(s).`, attemptsLeft: left });
  }

  // Bon code : la demande est consommée une seule fois (deux clics simultanés → un seul compte).
  const claimed = await PendingRegistration.findOneAndDelete({ _id: pending._id, codeHash: pending.codeHash, attempts: { $lt: MAX_VERIFY_ATTEMPTS } }).lean();
  if (!claimed) throw new BadRequest(INVALID_PENDING);

  const profile = { name: claimed.name, phone: claimed.phone, country: claimed.country, language: claimed.language };
  let user = await User.findOne({ email: claimed.email }).select('+emailVerifyCode');
  if (user) {
    if (!isUnconfirmedLegacy(user)) throw new BadRequest(EMAIL_TAKEN);
    // Ancien compte jamais confirmé : on le complète plutôt que d'en créer un second.
    Object.assign(user, profile, { password: claimed.passwordHash, isEmailVerified: true, emailVerifyCode: null, emailVerifyExpires: null });
  } else {
    user = new User({ ...profile, email: claimed.email, password: claimed.passwordHash, role: 'client', isEmailVerified: true });
  }
  user.$locals.passwordHashed = true; // déjà haché à l'étape 1
  try {
    await user.save();
  } catch (err) {
    if (err.code === 11000) throw new BadRequest(EMAIL_TAKEN);
    throw err;
  }

  await log(req, user, 'REGISTER', 'auth', 'success', { country: user.country, language: user.language });
  inBackground('Bienvenue', sendWelcome({ email: user.email, name: user.name, language: user.language }));
  return res.status(201).json({ token: signSession(user), ...publicAccount(user) });
};

// ─── Échecs de connexion : un seul compteur pour le mot de passe et tous les codes ──
const LOGIN_FIELDS = '+password +twoFactorSecret +failedLoginAttempts +lockUntil +lastLoginAt +emailOtpCode +emailOtpExpires +emailVerifyCode +sessionVersion +appCodeOnly';

const lockedMessage = (user) => `Compte temporairement verrouillé après trop d'échecs. Réessayez dans ${Math.ceil((user.lockUntil - Date.now()) / MINUTE)} minute(s).`;
const refuseLocked = (res, message) => res.status(423).json({ code: 'ACCOUNT_LOCKED', message });
const lockedFor = (policy) => `Trop de codes incorrects. Compte bloqué pendant ${policy.lockMinutes} minute(s).`;

/** $inc atomique : des essais envoyés en même temps comptent tous. @returns {number} essais restants (0 = bloqué) */
async function countFailure(req, user, step, policy) {
  const counted = await User.findByIdAndUpdate(user._id, { $inc: { failedLoginAttempts: 1 } }, { returnDocument: 'after' }).select('+failedLoginAttempts').lean();
  const attempts = counted?.failedLoginAttempts ?? policy.maxFailedAttempts;
  if (attempts >= policy.maxFailedAttempts) {
    // Le code e-mail en cours est annulé : après le blocage, il faudra en demander un nouveau.
    await User.updateOne({ _id: user._id }, { $set: { lockUntil: new Date(Date.now() + policy.lockMs), emailOtpCode: null, emailOtpExpires: null } });
  }
  await log(req, user, 'LOGIN_FAILED', 'auth', 'failure', { attempts, step });
  return Math.max(0, policy.maxFailedAttempts - attempts);
}

/** Blocage terminé : un jeu complet de nouveaux essais, pas un seul. */
async function releaseExpiredLock(user) {
  if (!user.lockUntil) return;
  await User.updateOne({ _id: user._id, lockUntil: { $lte: new Date() } }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
}

/** Refus d'un second facteur faux : essais restants, ou blocage. */
async function refuseCode(req, res, user, step, message, policy) {
  const left = await countFailure(req, user, step, policy);
  if (!left) return refuseLocked(res, lockedFor(policy));
  return res.status(401).json({ message: `${message} ${left} tentative(s) restante(s).`, attemptsLeft: left });
}

const isFirstLoginToday = (lastLoginAt) => {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return !lastLoginAt || new Date(lastLoginAt) < midnight;
};

/** Sans 2FA. Admin : code après 8 h d'inactivité. Client : première connexion du jour seulement. */
const needsEmailCode = (user) => (user.role === 'admin'
  ? Date.now() - new Date(user.lastLoginAt || 0).getTime() > ADMIN_INACTIVITY_MS
  : isFirstLoginToday(user.lastLoginAt));

/** Envoie un code de connexion, au plus un par minute même sur deux clics simultanés. */
async function issueEmailCode(res, user) {
  const now = Date.now();
  const code = sixDigits();
  const issued = await User.findOneAndUpdate(
    {
      _id: user._id,
      $or: [{ emailOtpCode: null }, { emailOtpExpires: null }, { emailOtpExpires: { $lte: new Date(now + CODE_TTL_MS - RESEND_MS) } }],
    },
    { $set: { emailOtpCode: sha256(code), emailOtpExpires: new Date(now + CODE_TTL_MS) } },
  );
  if (!issued) { // envoyé il y a moins de 60 s : il reste valable
    const sentAt = user.emailOtpExpires ? user.emailOtpExpires.getTime() - CODE_TTL_MS : now;
    return res.status(202).json({ emailOtpRequired: true, codeSent: false, resendIn: secondsLeft(sentAt + RESEND_MS) });
  }
  // La réponse n'attend pas Gmail : un envoi lent dépassait le délai du navigateur.
  inBackground('Code de connexion', sendEmailOTP({ email: user.email, name: user.name, language: user.language }, code));
  return res.status(202).json({ emailOtpRequired: true, codeSent: true, resendIn: RESEND_MS / 1000 });
}

// ─── Connexion ───────────────────────────────────────────────────────────────
const login = async (req, res) => {
  const { password, twoFactorCode, emailOtp, sendEmailCode } = req.body;
  const email = readEmail(req.body.email);
  if (!email || !password) throw new BadRequest('Email et mot de passe requis.');
  if (typeof password !== 'string') throw new BadRequest('Mot de passe : texte attendu.');
  const policy = await requireAccountSecurity(); // avant toute lecture du compte : sans seuils, aucune connexion

  const user = await User.findOne({ email }).select(LOGIN_FIELDS);
  if (user && user.lockUntil && user.lockUntil > Date.now()) return refuseLocked(res, lockedMessage(user));
  if (user) await releaseExpiredLock(user);

  const matches = await bcrypt.compare(password, user ? user.password : NO_ACCOUNT_HASH);
  if (!user || !matches) {
    if (user) await countFailure(req, user, 'password', policy);
    // Inscription commencée mais jamais confirmée : dit seulement à qui connaît le mot de passe choisi,
    // et de la même façon qu'un compte existe déjà ou non avec cette adresse.
    const pending = await PendingRegistration.findOne({ email }).select('passwordHash').lean();
    if (pending && await bcrypt.compare(password, pending.passwordHash)) return res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: UNCONFIRMED });
    return res.status(401).json({ message: BAD_LOGIN });
  }

  if (!user.isActive) return res.status(403).json({ message: "Votre compte est désactivé. Contactez l'administrateur." });
  if (isUnconfirmedLegacy(user)) return res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: UNCONFIRMED });

  // 2FA actif : code de l'application, ou code par email si la personne le demande (« Confirmer par email »).
  const byEmail = Boolean(emailOtp) || sendEmailCode === true;
  if (user.twoFactorEnabled && !byEmail) {
    if (!twoFactorCode) return res.status(202).json({ twoFactorRequired: true });
    if (!await isTotpValid(twoFactorCode, user.twoFactorSecret, policy.totpToleranceSeconds)) return refuseCode(req, res, user, 'totp', 'Code 2FA invalide ou expiré.', policy);
  } else if (user.twoFactorEnabled || needsEmailCode(user)) {
    if (user.twoFactorEnabled && user.appCodeOnly) throw new BadRequest(APP_CODE_ONLY, { status: 403, code: 'APP_CODE_ONLY' });
    if (!emailOtp) return issueEmailCode(res, user);
    if (!user.emailOtpCode || !user.emailOtpExpires) throw new BadRequest('Aucun code en attente. Cliquez sur « Renvoyer un code ».');
    if (user.emailOtpExpires.getTime() < Date.now()) throw new BadRequest('Code expiré. Cliquez sur « Renvoyer un code ».');
    if (sha256(readCode(emailOtp)) !== user.emailOtpCode) return refuseCode(req, res, user, 'email_otp', 'Code incorrect.', policy);
  }

  // Sans effet si des essais simultanés viennent de bloquer le compte : le bon code deviné en rafale ne passe pas.
  const opened = await User.findOneAndUpdate(
    { _id: user._id, $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }] },
    { $set: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockUntil: null, emailOtpCode: null, emailOtpExpires: null } },
    { returnDocument: 'after' },
  ).select('+sessionVersion');
  if (!opened) return refuseLocked(res, lockedFor(policy));

  if (user.twoFactorEnabled && user.appCodeOnly) { // l'application vient de servir ; un mot de passe refait entre-temps garde son verrou
    await User.updateOne({ _id: user._id, password: user.password }, { $set: { appCodeOnly: false } });
  }

  await log(req, opened, 'LOGIN', 'auth', 'success', { role: opened.role, ...(user.twoFactorEnabled && { secondFactor: byEmail ? 'email' : 'application' }) });
  return res.json({ token: signSession(opened), ...publicAccount(opened) });
};

// ─── Mot de passe oublié ─────────────────────────────────────────────────────
/** Même réponse, au même rythme, que l'adresse ait un compte ou non : la recherche se fait après la réponse. */
const forgotPassword = async (req, res) => {
  const email = readEmail(req.body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequest('Adresse email invalide.');
  res.json({ success: true, message: 'Si un compte existe avec cette adresse, un lien vient d\'être envoyé. Pensez à vérifier les courriers indésirables.' });
  inBackground('Mot de passe oublié', issueResetLink(email));
};

async function issueResetLink(email) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const user = await User.findOneAndUpdate(
    {
      email, isActive: { $ne: false },
      $or: [{ resetExpires: null }, { resetExpires: { $lte: new Date(now + RESET_TTL_MS - RESEND_MS) } }],
    },
    { $set: { resetTokenHash: sha256(token), resetExpires: new Date(now + RESET_TTL_MS) } },
  ).lean();
  if (user) await sendPasswordReset({ email: user.email, name: user.name, language: user.language }, token);
}

const resetPassword = async (req, res) => {
  const { token } = req.body;
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw new BadRequest(INVALID_RESET, { code: 'RESET_INVALID' });
  const password = await bcrypt.hash(readPassword(req.body.password, 'Nouveau mot de passe'), BCRYPT_ROUNDS);

  // Le lien est consommé dans la même écriture : il ne sert qu'une fois. L'avoir reçu prouve l'adresse.
  const user = await User.findOneAndUpdate(
    { resetTokenHash: sha256(token), resetExpires: { $gt: new Date() } },
    {
      $set: {
        password, resetTokenHash: null, resetExpires: null, failedLoginAttempts: 0, lockUntil: null,
        isEmailVerified: true, emailVerifyCode: null, emailVerifyExpires: null, emailOtpCode: null, emailOtpExpires: null,
        appCodeOnly: true,
      },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!user) throw new BadRequest(INVALID_RESET, { code: 'RESET_INVALID' });
  await log(req, user, 'RESET_PASSWORD', 'account');
  return res.json({ success: true, message: 'Mot de passe modifié. Vous pouvez vous connecter.' });
};

const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) throw new BadRequest('Mot de passe actuel et nouveau requis.');
  if (typeof currentPassword !== 'string') throw new BadRequest('Mot de passe actuel : texte attendu.');
  const chosen = readPassword(newPassword, 'Nouveau mot de passe');

  const user = await User.findById(req.user._id).select('+password');
  if (!await bcrypt.compare(currentPassword, user.password)) {
    await log(req, user, 'CHANGE_PASSWORD_FAILED', 'account', 'failure');
    throw new BadRequest('Mot de passe actuel incorrect.');
  }

  // Tous les appareils connectés sont déconnectés, sauf celui-ci, qui reçoit un nouveau jeton.
  const updated = await User.findOneAndUpdate(
    { _id: user._id, password: user.password },
    { $set: { password: await bcrypt.hash(chosen, BCRYPT_ROUNDS), resetTokenHash: null, resetExpires: null }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after' },
  ).select('+sessionVersion');
  if (!updated) throw new BadRequest('Le mot de passe vient déjà d\'être changé.', { status: 409 });
  await log(req, updated, 'CHANGE_PASSWORD', 'account');
  return res.json({ success: true, message: 'Mot de passe mis à jour.', token: signSession(updated) });
};

// ─── Profil ──────────────────────────────────────────────────────────────────
const getProfile = async (req, res) => {
  const user = await User.findById(req.user._id)
    .select('name email phone country language role balance isActive isMaintenanceAllowed twoFactorEnabled createdAt');
  res.json({ success: true, user });
};

const updateProfile = async (req, res) => {
  const { name, phone, country, language } = req.body;
  const changes = {};
  if (name !== undefined) changes.name = text(name, 'Nom', { min: 1, max: 100 });
  if (phone !== undefined) changes.phone = text(phone, 'Téléphone', { max: 30 });
  if (country !== undefined) changes.country = text(country, 'Pays', { max: 100 }).slice(0, 2).toUpperCase();
  if (['fr', 'en'].includes(language)) changes.language = language;

  const user = await User.findByIdAndUpdate(req.user._id, { $set: changes }, { returnDocument: 'after', runValidators: true })
    .select('name email phone country language balance role');
  await log(req, user, 'UPDATE_PROFILE', 'account', 'success', changes);
  res.json({ success: true, user });
};

// ─── Double authentification ─────────────────────────────────────────────────
const setup2FA = async (req, res) => {
  if (req.user.twoFactorEnabled) throw new BadRequest('2FA déjà activé sur ce compte.');
  const secret = otplib.generateSecret();
  const otpauth = otplib.generateURI({ issuer: process.env.APP_NAME || 'MobileUnlockStore', label: req.user.email, secret });
  // Filtre : ne remplace jamais le secret d'une double authentification déjà active.
  const { matchedCount } = await User.updateOne({ _id: req.user._id, twoFactorEnabled: { $ne: true } }, { $set: { twoFactorSecret: secret } });
  if (!matchedCount) throw new BadRequest('2FA déjà activé sur ce compte.');
  res.json({ success: true, qrCode: await QRCode.toDataURL(otpauth), secret });
};

const enable2FA = async (req, res) => {
  if (!req.body.code) throw new BadRequest('Code requis.');
  const user = await User.findById(req.user._id).select('+twoFactorSecret');
  if (!user.twoFactorSecret) throw new BadRequest("Lancez d'abord la configuration 2FA.");
  const { totpToleranceSeconds } = await requireAccountSecurity();
  if (!await isTotpValid(req.body.code, user.twoFactorSecret, totpToleranceSeconds)) throw new BadRequest('Code invalide. Vérifiez votre application.');
  await User.updateOne({ _id: user._id, twoFactorSecret: user.twoFactorSecret }, { $set: { twoFactorEnabled: true, appCodeOnly: false } });
  await log(req, user, 'ENABLE_2FA', 'account');
  res.json({ success: true, message: '2FA activé avec succès.' });
};

const disable2FA = async (req, res) => {
  if (!req.body.code) throw new BadRequest('Code requis pour désactiver le 2FA.');
  const user = await User.findById(req.user._id).select('+twoFactorSecret');
  const { totpToleranceSeconds } = await requireAccountSecurity();
  if (!await isTotpValid(req.body.code, user.twoFactorSecret, totpToleranceSeconds)) throw new BadRequest('Code invalide.');
  await User.updateOne({ _id: user._id }, { $set: { twoFactorEnabled: false }, $unset: { twoFactorSecret: 1 } });
  await log(req, user, 'DISABLE_2FA', 'account');
  res.json({ success: true, message: '2FA désactivé.' });
};

module.exports = {
  register, verifyEmail, login, forgotPassword, resetPassword, changePassword,
  getProfile, updateProfile, setup2FA, enable2FA, disable2FA,
};
