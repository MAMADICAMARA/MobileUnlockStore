'use strict';
// Une seule sortie pour les erreurs de toutes les routes :
//  - demande mal formée → 4xx avec un message lisible, jamais 500 ;
//  - vraie panne → 500 au message neutre ; le détail reste dans les journaux du serveur ;
//  - une route asynchrone qui échoue répond toujours, et n'arrête plus le serveur.

const Layer = require('express/lib/router/layer');
const multer = require('multer');
const ActivityLog = require('../models/ActivityLog');

const NEUTRAL = 'Erreur interne du serveur.';

/** Express 4 ignore une promesse rejetée : la requête restait sans réponse et Node s'arrêtait. */
function catchAsyncErrors() {
  if (Layer.prototype.handle_request.catchesPromises) return;
  Layer.prototype.handle_request = function handle(req, res, next) {
    if (this.handle.length > 3) return next();
    try {
      const pending = this.handle(req, res, next);
      if (pending && typeof pending.then === 'function') pending.then(undefined, (err) => next(err || new Error('Échec sans motif')));
    } catch (err) {
      next(err);
    }
    return undefined;
  };
  Layer.prototype.handle_request.catchesPromises = true;
}

function validationMessage(err) {
  const messages = Object.values(err.errors || {}).map((e) => (e.name === 'CastError' || /^(Cast|Path|Validator)/.test(e.message) ? `Valeur invalide ou manquante : ${e.path}.` : e.message));
  return [...new Set(messages)].join(' ') || 'Données invalides.';
}

/** @returns {{status:number, message:string, code?:string, extra?:Object}} */
function describeError(err, fallback = NEUTRAL) {
  // Seules nos erreurs (httpStatus) et celles d'Express (expose) choisissent leur code : celui d'un
  // service extérieur (ex. 401 d'un fournisseur) ne doit jamais devenir la réponse faite au client.
  const own = err && (err.httpStatus || (err.expose ? err.status : undefined));
  if (err && err.type === 'entity.parse.failed') return { status: 400, message: 'Corps de requête JSON invalide.' };
  if (err && err.type === 'entity.too.large') return { status: 413, message: 'Les données envoyées sont trop volumineuses.' };
  if (Number.isInteger(own) && own >= 400 && own < 500) return { status: own, message: err.message, code: typeof err.code === 'string' ? err.code : undefined, extra: err.extra };
  if (err instanceof multer.MulterError) return { status: 400, message: err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux.' : 'Fichier refusé.' };
  if (err instanceof URIError) return { status: 400, message: 'Adresse invalide.' };
  if (err && err.name === 'ValidationError') return { status: 400, message: validationMessage(err) };
  if (err && err.name === 'CastError') return { status: 400, message: 'Valeur ou identifiant invalide.' };
  if (err && err.code === 11000) return { status: 409, message: 'Cet élément existe déjà.' };
  if (Number.isInteger(own) && err.extra !== undefined) return { status: own, message: err.message, extra: err.extra }; // refus rédigé pour le client
  return { status: 500, message: fallback };
}

/** Réponse d'erreur d'une route. @param {string} [fallback] message neutre en cas de panne */
function sendError(res, err, fallback) {
  const { status, message, code, extra } = describeError(err, fallback);
  if (status >= 500) console.error(`❌ ${res.req.method} ${res.req.path} :`, err && err.stack ? err.stack : err);
  return res.status(status).json({ success: false, status: 'error', message, ...(code ? { code } : {}), ...(extra || {}) });
}

const SYSTEM_USER = () => process.env.SYSTEM_USER_ID || '000000000000000000000000';

/** Trace d'une panne dans « Journaux système » (espace admin). Jamais bloquant. */
function logSystem(action, status, details, req) {
  ActivityLog.create({
    userId: SYSTEM_USER(), userEmail: 'system@gsmfacile.com', userName: 'Système',
    action, category: 'system', status, details,
    ip: (req && req.ip) || '', userAgent: (req && req.headers['user-agent']) || '',
  }).catch((err) => console.error('[LOG SYSTÈME]', err.message));
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (describeError(err).status >= 500) {
    logSystem('SERVER_ERROR', 'failure', {
      method: req.method, url: req.path, message: String((err && err.message) || err).slice(0, 500),
      ...(process.env.NODE_ENV === 'production' ? {} : { stack: String((err && err.stack) || '').split('\n').slice(0, 5) }),
    }, req);
  }
  return sendError(res, err);
}

module.exports = { catchAsyncErrors, describeError, sendError, errorHandler, logSystem };
