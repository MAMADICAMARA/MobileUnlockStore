'use strict';
// L'application : sécurité, limites, routes, erreurs. Le démarrage (base, tâches de fond) est dans server.js.

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const { catchAsyncErrors, errorHandler } = require('./middleware/errors');
catchAsyncErrors(); // avant toute route : une route asynchrone qui échoue répond toujours

const limits = require('./middleware/limits');
const { BadRequest } = require('./utils/input');

const app = express();

// Nombre de relais entre le visiteur et l'application. En ligne : Cloudflare puis Render. Un nombre trop
// petit donnerait l'adresse de Cloudflare pour tout le monde ; trop grand, une adresse que le visiteur peut inventer.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? (process.env.RENDER ? 2 : 1)));

// ─── En-têtes de sécurité : l'API ne sert que du JSON ────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
  },
}));

// ─── Sites autorisés à appeler l'API ─────────────────────────────────────────
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4173')
  .split(',').map((o) => o.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    // Un refus n'est pas une panne : 403, sans ligne dans les journaux système. Cas courant : le robot
    // de Vercel, qui ouvre l'adresse propre à chaque déploiement.
    console.warn(`CORS : origine refusée ${origin.slice(0, 200)}`);
    return callback(new BadRequest('Origine non autorisée.', { status: 403 }));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
}));

// ─── Corps des requêtes ──────────────────────────────────────────────────────
// Octets reçus conservés : les signatures des confirmations de paiement portent sur eux, pas sur le JSON relu.
const keepRaw = (req, res, buf) => { req.rawBody = buf; };
app.use(express.json({ limit: '1mb', verify: keepRaw }));
app.use(express.urlencoded({ extended: true, limit: '1mb', verify: keepRaw }));

// ─── Limites de débit ────────────────────────────────────────────────────────
app.use('/api', limits.api);
app.use(['/api/payments/webhook', '/api/provider-feedback', '/api/webhook'], limits.callbacks);
app.use('/api/auth/register', limits.register);
app.use('/api/auth/verify-email', limits.verifyEmail);
app.use('/api/auth/login', limits.login);
app.use('/api/auth/forgot-password', limits.forgotPassword);
app.use('/api/auth/reset-password', limits.resetPassword);
app.use('/api/auth/change-password', limits.changePassword);
app.use('/api/auth/2fa', limits.twoFactor);
app.use(['/api/services/popular', '/api/services/recent', '/api/services/stats', '/api/catalog'], limits.catalog);
app.post('/api/support/contact', limits.contact);
app.post(/^\/api\/support\/tickets/, limits.tickets);
app.post('/api/orders', limits.orders);
app.post('/api/payments/initiate', limits.payments);

// ─── Routes ──────────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.json({ status: 'OK', message: 'MobileUnlockStore API', version: '1.0.0' }));

app.use('/api/auth', require('./routes/authRoutes'));
// Avant /api/admin : ces deux espaces ont leur propre routeur.
app.use('/api/admin/forum', require('./routes/forumAdminRoutes'));
app.use('/api/admin/tutorials', require('./routes/tutorialAdminRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/services', require('./routes/serviceRoutes'));
app.use('/api/system', require('./routes/systemRoutes'));
app.use('/api/licenses', require('./routes/licenseRoutes'));
app.use('/api/support', require('./routes/supportRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/payments', require('./routes/paymentRoutes'));
app.use('/api/faq', require('./routes/faqRoutes'));
app.use('/api/activity', require('./routes/activityRoutes'));
app.use('/api/forum', require('./routes/forumRoutes'));
app.use('/api/tutorials', require('./routes/tutorialRoutes'));
app.use('/api/announcements', require('./routes/announcementRoutes'));
// Réponses des fournisseurs de déblocage : publiques, signature contrôlée par l'adaptateur.
// /api/webhook est l'ancienne adresse, encore enregistrée chez certains fournisseurs : même traitement.
app.use(['/api/provider-feedback', '/api/webhook'], require('./routes/providerFeedbackRoutes'));
// En dernier : ses chemins (/providers, /catalog…) partent directement de /api.
app.use('/api', require('./routes/providerRoutes'));

app.use((req, res) => res.status(404).json({ success: false, status: 'error', message: 'Route non trouvée.' }));
app.use(errorHandler);

module.exports = app;
