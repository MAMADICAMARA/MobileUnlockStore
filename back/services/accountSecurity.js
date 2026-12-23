'use strict';
// Seuils de sécurité des comptes : SEULE source du nombre d'échecs avant blocage, de la durée du blocage et de
// la tolérance d'horloge des codes de l'application d'authentification (TOTP). La connexion (mot de passe, code
// reçu par e-mail, code de l'application) et la confirmation des actions sensibles (utils/totp.js) les partagent,
// avec le même compteur d'échecs (User.failedLoginAttempts) et le même blocage (User.lockUntil).
//
// Règles strictes (comme les paramètres financiers, ADR-002) :
//  - aucune valeur dans le code : sans version valide en base, connexion et confirmations sont refusées ;
//  - la version 1 est lue UNE fois dans les variables du serveur (SECURITY_*), au premier démarrage : la connexion
//    ne peut pas attendre qu'un admin saisisse les seuils, puisqu'il doit lui-même se connecter pour le faire.
//    Sans ces variables, le serveur refuse de démarrer ;
//  - ensuite la base seule fait foi : un admin modifie les seuils (aperçu, motif, code 2FA), chaque version est gardée ;
//  - validation sans conversion. Seules bornes du code : la logique (au moins 1) et les normes citées ci-dessous.

const SecuritySettings = require('../models/SecuritySettings');

const { SECURITY_KEYS } = SecuritySettings;
const MINUTE_MS = 60_000;
// Normes, pas des choix : pas de temps des codes TOTP (RFC 6238 §4, celui des applications d'authentification),
// tolérance d'au plus un pas (RFC 6238 §5.2), au plus 100 échecs consécutifs sur un compte (NIST SP 800-63B §5.2.2).
const TOTP_STEP_SECONDS = 30;
const NIST_MAX_FAILED_ATTEMPTS = 100;

/** Variables du serveur lues au premier démarrage seulement (aucune version en base). */
const ENV_NAMES = Object.freeze({
  maxFailedAttempts: 'SECURITY_MAX_FAILED_ATTEMPTS',
  lockMinutes: 'SECURITY_LOCK_MINUTES',
  totpToleranceSeconds: 'SECURITY_TOTP_TOLERANCE_SECONDS',
});

const LABELS = Object.freeze({
  maxFailedAttempts: 'Échecs avant blocage du compte',
  lockMinutes: 'Durée du blocage',
  totpToleranceSeconds: 'Tolérance d\'horloge des codes de l\'application',
});

const UNITS = Object.freeze({ maxFailedAttempts: 'essai(s)', lockMinutes: 'minute(s)', totpToleranceSeconds: 'seconde(s)' });

/** Bornes du code, renvoyées à l'administration pour l'aide des champs : logique et normes, aucun choix métier. */
const LIMITS = Object.freeze({
  maxFailedAttempts: Object.freeze({ min: 1, max: NIST_MAX_FAILED_ATTEMPTS, norm: 'NIST SP 800-63B §5.2.2' }),
  lockMinutes: Object.freeze({ min: 1 }),
  totpToleranceSeconds: Object.freeze({ min: 0, max: TOTP_STEP_SECONDS, norm: 'RFC 6238 §5.2' }),
});

class SecurityRefused extends Error {
  constructor(httpStatus, code, message, extra = {}) {
    super(message);
    this.name = 'SecurityRefused';
    this.httpStatus = httpStatus;
    this.code = code;
    this.extra = extra;
  }
}

/** Version absente ou abîmée en base : ni connexion ni confirmation (jamais de valeur de secours). */
const unavailable = () => new SecurityRefused(503, 'SECURITY_NOT_CONFIGURED',
  'Connexion momentanément impossible : les seuils de sécurité des comptes sont introuvables. Réessayez plus tard.',
  { code: 'SECURITY_NOT_CONFIGURED' });

const view = (doc) => (doc ? {
  id: doc._id, version: doc.version, values: { ...doc.values }, origin: doc.origin, reason: doc.reason,
  createdBy: doc.createdBy, createdAt: doc.createdAt, previousVersion: doc.previousVersion,
} : null);

/** Version la plus récente, ou null si aucune n'existe. */
async function currentSecuritySettings() {
  return view(await SecuritySettings.findOne().sort({ version: -1 }).lean());
}

const securityHistory = (limit = 50) => SecuritySettings.find().sort({ version: -1 }).limit(limit)
  .populate('createdBy', 'name email').lean().then((rows) => rows.map(view));

/**
 * Validation stricte d'une version complète. Toutes les erreurs sont renvoyées ensemble ; rien n'est converti.
 * @returns {Object} les valeurs, telles quelles
 * @throws {SecurityRefused} INVALID_SETTINGS avec `errors` : { clé: message }
 */
function validateValues(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new SecurityRefused(400, 'INVALID_SETTINGS', 'Seuils attendus sous forme d\'objet.', { errors: { _: 'Objet attendu.' } });
  }
  const errors = {};
  for (const key of Object.keys(input)) {
    if (!SECURITY_KEYS.includes(key)) errors[key] = 'Paramètre inconnu.';
  }
  const values = {};
  for (const key of SECURITY_KEYS) {
    const value = input[key];
    const { min, max, norm } = LIMITS[key];
    if (value === undefined || value === null || value === '') errors[key] = 'Valeur obligatoire.';
    else if (typeof value !== 'number' || !Number.isSafeInteger(value)) errors[key] = 'Nombre entier attendu (aucune conversion).';
    else if (value < min) errors[key] = `Au moins ${min} ${UNITS[key]}.`;
    else if (max !== undefined && value > max) errors[key] = `Au plus ${max} ${UNITS[key]} (norme ${norm}).`;
    else values[key] = value;
  }
  // Un blocage doit finir à une date que le serveur sait écrire.
  if (values.lockMinutes !== undefined && !Number.isFinite(new Date(Date.now() + values.lockMinutes * MINUTE_MS).getTime())) {
    errors.lockMinutes = 'Durée trop longue.';
  }
  if (Object.keys(errors).length) {
    throw new SecurityRefused(400, 'INVALID_SETTINGS', `Seuils refusés : ${Object.keys(errors).length} erreur(s). Rien n'a été enregistré.`, { errors });
  }
  return values;
}

/** Problèmes d'une version déjà en base (vide : elle est valide). */
function storedProblems(settings) {
  try {
    validateValues(settings.values);
    return [];
  } catch (err) {
    if (err.name !== 'SecurityRefused') throw err;
    return Object.entries(err.extra.errors || {}).map(([key, message]) => `${key} : ${message}`);
  }
}

/**
 * Seuils à appliquer, relus et revalidés à chaque appel : une nouvelle version vaut sans redémarrage, et une
 * version abîmée en base vaut une absence.
 * @returns {Promise<{version:number, maxFailedAttempts:number, lockMinutes:number, lockMs:number, totpToleranceSeconds:number}>}
 * @throws {SecurityRefused} SECURITY_NOT_CONFIGURED (503)
 */
async function requireAccountSecurity() {
  const current = await currentSecuritySettings();
  if (!current || storedProblems(current).length) throw unavailable();
  const { maxFailedAttempts, lockMinutes, totpToleranceSeconds } = current.values;
  return { version: current.version, maxFailedAttempts, lockMinutes, lockMs: lockMinutes * MINUTE_MS, totpToleranceSeconds };
}

/** Sens qui affaiblit la protection : plus d'essais, blocage plus court, tolérance plus large. */
const weakens = (key, before, after) => (key === 'lockMinutes' ? after < before : after > before);

/** Changements valeur par valeur entre deux versions ; `weakens` : la protection des comptes baisse. */
function diffValues(before, after) {
  return SECURITY_KEYS
    .filter((key) => !before || before[key] !== after[key])
    .map((key) => ({
      key, label: LABELS[key], before: before ? before[key] : null, after: after[key],
      weakens: Boolean(before) && weakens(key, before[key], after[key]),
    }));
}

function readHeader({ reason, expectedVersion }, current) {
  const motive = typeof reason === 'string' ? reason.trim() : '';
  if (motive.length < 3) throw new SecurityRefused(400, 'REASON_REQUIRED', 'Indiquez le motif de la modification (3 caractères au moins).');
  if (expectedVersion !== current.version) {
    throw new SecurityRefused(409, 'SETTINGS_CHANGED',
      'Les seuils ont changé depuis l\'ouverture du formulaire. Rechargez la page et vérifiez les valeurs en vigueur.',
      { currentVersion: current.version });
  }
  return motive.slice(0, 500);
}

/** Aperçu, sans motif ni code : valeurs validées et changements par rapport à la version en vigueur. */
async function previewSave(values) {
  const next = validateValues(values);
  const current = await currentSecuritySettings();
  return { next, current, changes: diffValues(current && current.values, next) };
}

/**
 * Tous les contrôles d'un enregistrement, sans rien écrire. Appelé AVANT la double authentification :
 * une demande refusée (valeur invalide, version périmée, confirmation absente) ne consomme pas le code.
 * @returns {Promise<{next:Object, current:Object, motive:string, changes:Array}>}
 * @throws {SecurityRefused}
 */
async function checkSave({ values, reason, expectedVersion, confirm }) {
  const { next, current, changes } = await previewSave(values);
  if (!current) throw unavailable(); // la version 1 vient du démarrage du serveur, jamais de l'administration
  const motive = readHeader({ reason, expectedVersion }, current);
  if (!changes.length) throw new SecurityRefused(400, 'NO_CHANGE', 'Aucune valeur modifiée : rien à enregistrer.');
  if (confirm !== true) {
    throw new SecurityRefused(409, 'CONFIRMATION_REQUIRED', 'Vérifiez l\'aperçu des changements puis confirmez l\'enregistrement.', { changes });
  }
  return { next, current, motive, changes };
}

/**
 * Enregistre une nouvelle version complète (contrôles de checkSave refaits ici). Écriture conditionnelle :
 * l'index unique sur la version refuse un second enregistrement concurrent sur la même version de départ.
 * @returns {Promise<{settings:Object, previous:Object, changes:Array}>}
 * @throws {SecurityRefused}
 */
async function saveSecuritySettings({ values, reason, expectedVersion, confirm, adminId }) {
  if (!adminId) throw new SecurityRefused(400, 'INVALID_INPUT', 'Auteur de la modification requis.');
  const { next, current, motive, changes } = await checkSave({ values, reason, expectedVersion, confirm });
  let saved;
  try {
    saved = await SecuritySettings.create({
      version: current.version + 1, values: next, origin: 'admin', reason: motive, createdBy: adminId, previousVersion: current.version,
    });
  } catch (err) {
    if (err.code === 11000) throw new SecurityRefused(409, 'SETTINGS_CHANGED', 'Un autre administrateur vient d\'enregistrer des seuils. Rechargez la page.');
    throw err;
  }
  return { settings: view(saved.toObject()), previous: current, changes };
}

/** Variables du serveur → valeurs, ou la liste des problèmes (rien n'est corrigé ni deviné). */
function readEnvironment(env) {
  const problems = [];
  const values = {};
  for (const key of SECURITY_KEYS) {
    const name = ENV_NAMES[key];
    const raw = env[name];
    if (raw === undefined || raw === '') problems.push(`${name} manquante (${LABELS[key]}, en ${UNITS[key]}).`);
    else if (!/^\d+$/.test(raw)) problems.push(`${name} : nombre entier positif attendu, reçu « ${raw} ».`);
    else values[key] = Number(raw);
  }
  if (problems.length) return { values, problems };
  try {
    return { values: validateValues(values), problems };
  } catch (err) {
    if (err.name !== 'SecurityRefused') throw err;
    return { values, problems: Object.entries(err.extra.errors || {}).map(([key, message]) => `${ENV_NAMES[key] || key} : ${message}`) };
  }
}

/**
 * Démarrage du serveur : garantit une version valide en base AVANT la première requête.
 *  - version valide en base → rien n'est écrit, les variables SECURITY_* sont ignorées (la base fait foi) ;
 *  - aucune version, ou la plus récente abîmée → nouvelle version lue dans les variables SECURITY_* ;
 *  - variables absentes ou invalides → refus de démarrer, avec la liste des problèmes.
 * @returns {Promise<{settings:Object, created:boolean, ignoredEnv:string[]}>}
 * @throws {SecurityRefused} SECURITY_NOT_CONFIGURED avec `problems`
 */
async function bootstrapAccountSecurity(env = process.env) {
  await SecuritySettings.init(); // index unique sur la version construit avant toute écriture
  const present = Object.values(ENV_NAMES).filter((name) => env[name] !== undefined);
  const existing = await currentSecuritySettings();
  const damage = existing ? storedProblems(existing) : [];
  if (existing && !damage.length) return { settings: existing, created: false, ignoredEnv: present };

  const { values, problems } = readEnvironment(env);
  if (problems.length) {
    throw new SecurityRefused(500, 'SECURITY_NOT_CONFIGURED', existing
      ? `la version ${existing.version} des seuils de sécurité en base est invalide (${damage.join(' ; ')}). Pour la remplacer, renseignez ces variables du serveur :`
      : 'les seuils de sécurité des comptes ne sont pas encore en base. Renseignez ces variables du serveur pour le premier démarrage (elles seront enregistrées en base, puis modifiables dans Admin → Sécurité des comptes) :',
    { problems });
  }
  try {
    const saved = await SecuritySettings.create({
      version: existing ? existing.version + 1 : 1, values, origin: 'environment', createdBy: null,
      previousVersion: existing ? existing.version : null,
      reason: existing
        ? `Version ${existing.version} invalide en base, remplacée par les variables du serveur au démarrage.`
        : 'Valeurs initiales lues dans les variables du serveur au premier démarrage.',
    });
    return { settings: view(saved.toObject()), created: true, ignoredEnv: [] };
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Démarrage simultané : l'autre serveur vient d'enregistrer cette version ; elle est relue et vérifiée.
    const winner = await currentSecuritySettings();
    if (!winner || storedProblems(winner).length) throw err;
    return { settings: winner, created: false, ignoredEnv: present };
  }
}

module.exports = {
  requireAccountSecurity, bootstrapAccountSecurity, currentSecuritySettings, securityHistory,
  validateValues, diffValues, previewSave, checkSave, saveSecuritySettings,
  SecurityRefused, SECURITY_KEYS, ENV_NAMES, LABELS, UNITS, LIMITS,
};
