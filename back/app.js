// back/app.js
const express    = require('express');
const cors       = require('cors');
const rateLimit  = require('express-rate-limit');
const path       = require('path');

const authRoutes    = require('./routes/authRoutes');
const adminRoutes   = require('./routes/adminRoutes');
const orderRoutes   = require('./routes/orderRoutes');
const serviceRoutes = require('./routes/serviceRoutes');
const systemRoutes  = require('./routes/systemRoutes');
const licenseRoutes = require('./routes/licenseRoutes');
const supportRoutes = require('./routes/supportRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const providerRoutes = require('./routes/providerRoutes');
const webhookRoutes  = require('./routes/webhookRoutes');
const providerFeedbackRoutes = require('./routes/providerFeedbackRoutes');
const faqRoutes              = require('./routes/faqRoutes');

const app = express();

// Render (et la plupart des hébergeurs cloud) placent l'app derrière un reverse proxy.
// Sans cette ligne, express-rate-limit ne peut pas lire X-Forwarded-For et rejette les requêtes.
app.set('trust proxy', 1);

// ─── CORS ────────────────────────────────────────────────────────────────────
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4173')
  .split(',').map(o => o.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS bloqué pour: ${origin}`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ─── Preflight OPTIONS ───────────────────────────────────────────────────────
app.options('*', cors({ origin: ALLOWED_ORIGINS, credentials: true }));

// ─── Parsers ─────────────────────────────────────────────────────────────────
// `verify` conserve le corps brut (req.rawBody) — requis pour vérifier la
// signature des webhooks Stripe et Binance Pay, qui signent les octets exacts
// reçus (un re-JSON.stringify(req.body) ne redonnerait pas le même résultat).
app.use(express.json({ limit: '10mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true }));

// ─── Rate Limiting ───────────────────────────────────────────────────────────
// ✅ Toujours ajouter les headers CORS même sur les réponses 429 — factorisé
// car réutilisé par les deux limiteurs ci-dessous.
const rateLimitHandler = (message) => (req, res) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS[0] || '*');
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.status(429).json({ success: false, message });
};

// Inscription — strict : 10 tentatives / 15 minutes par IP (anti spam de comptes)
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders:   false,
  handler: rateLimitHandler('Trop de tentatives d\'inscription. Réessayez dans 15 minutes.'),
  skip: (req) => req.method === 'OPTIONS', // ne pas limiter les preflight
});

// Connexion — compteur séparé de l'inscription : un mot de passe correct mais
// un code 2FA saisi deux ou trois fois de travers ne doit pas épuiser le même
// quota que les tentatives de force brute sur le mot de passe.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders:   false,
  handler: rateLimitHandler('Trop de tentatives de connexion. Réessayez dans 15 minutes.'),
  skip: (req) => req.method === 'OPTIONS',
});

// Changement de mot de passe — strict : 5 tentatives / 15 minutes (B-1 complément rate limit)
const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders:   false,
  handler: rateLimitHandler('Trop de tentatives de changement de mot de passe. Réessayez dans 15 minutes.'),
  skip: (req) => req.method === 'OPTIONS',
});

// Vérification OTP email — strict : 10 tentatives / 15 minutes par IP
// (code à 6 chiffres = 900 000 combinaisons → brute force possible sans ce limiteur)
const verifyEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders:   false,
  handler: rateLimitHandler('Trop de tentatives de vérification. Réessayez dans 15 minutes.'),
  skip: (req) => req.method === 'OPTIONS',
});

// API général — 200 requêtes / minute par IP
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  message: { success: false, message: 'Trop de requêtes. Réessayez dans un instant.' },
  standardHeaders: true,
  legacyHeaders:   false,
  skip: (req) => req.method === 'OPTIONS',
});

// ⚠️ Appliquer les limiteurs auth AVANT les routes auth
app.use('/api/auth/register',        registerLimiter);
app.use('/api/auth/login',           loginLimiter);
app.use('/api/auth/change-password', changePasswordLimiter);
app.use('/api/auth/verify-email',    verifyEmailLimiter);
app.use('/api',                       apiLimiter);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'OK', message: 'MobileUnlockStore API', version: '1.0.0' });
});

// ─── Routes ──────────────────────────────────────────────────────────────────
app.use('/api/auth',          authRoutes);
app.use('/api/admin',         adminRoutes);
app.use('/api/orders',        orderRoutes);
app.use('/api/services',      serviceRoutes);
app.use('/api/system',        systemRoutes);
app.use('/api/licenses',      licenseRoutes);
app.use('/api/support',       supportRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payments',      paymentRoutes);
// Fournisseurs API — routes protégées admin définies en interne (voir providerRoutes.js)
app.use('/api',               providerRoutes);
// Webhooks fournisseurs — PUBLIC, sécurisé par signature HMAC (pas de JWT)
app.use('/api/webhook',       webhookRoutes);
// Callbacks fournisseurs API (Dhru, UnlockRapide, REST générique) — PUBLIC, auth dans l'adaptateur
app.use('/api/provider-feedback', providerFeedbackRoutes);
app.use('/api/faq',               faqRoutes);

const activityRoutes = require('./routes/activityRoutes');
app.use('/api/activity',          activityRoutes);

// ─── Fichiers statiques (uploads) ────────────────────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ─── 404 ─────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ status: 'error', message: 'Route non trouvée.' });
});

// ─── Gestionnaire d'erreurs global ───────────────────────────────────────────
app.use((err, req, res, next) => {
  // F12 fix : corps JSON invalide — body-parser émet un 400 sans status
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Corps de requête JSON invalide.' });
  }
  const status = err.status || err.statusCode || 500;
  // En production on ne divulgue pas les détails d'erreur internes (5xx)
  const isProd   = process.env.NODE_ENV === 'production';
  const message  = isProd && status >= 500 ? 'Erreur interne du serveur.' : (err.message || 'Erreur interne du serveur.');
  if (status >= 500) console.error('❌ Erreur globale:', err.message, err.stack);
  res.status(status).json({ status: 'error', message });
});

module.exports = app;


// require('dotenv').config();
// const express = require('express');
// const morgan  = require('morgan');

// const app = express();

// // Importation des fichiers de routes
// const authRoutes         = require('./routes/authRoutes');
// const notificationRoutes = require('./routes/notificationRoutes');
// const adminRoutes        = require('./routes/adminRoutes');
// const serviceRoutes      = require('./routes/serviceRoutes');
// const employeeRoutes     = require('./routes/employeeRoutes');
// const orderRoutes        = require('./routes/orderRoutes');
// const userRoutes         = require('./routes/userRoutes');
// const supportRoutes      = require('./routes/supportRoutes');
// const licenseRoutes      = require('./routes/licenseRoutes');
// const paymentRoutes      = require('./routes/paymentRoutes');
// const systemRoutes       = require('./routes/systemRoutes');

// // ─── Middlewares essentiels ───────────────────────────────────────────────────
// // Note : helmet et rate-limit sont appliqués dans server.js (couche extérieure)
// app.use(morgan('dev'));
// app.use(express.json({ limit: '10mb' }));
// app.use(express.urlencoded({ extended: true, limit: '10mb' }));
// app.use('/api/system', systemRoutes);

// // Middleware de santé et de test
// app.get('/health', (req, res) => {
//   res.status(200).json({
//     status: 'success',
//     message: 'Server is healthy',
//     timestamp: new Date().toISOString(),
//     environment: process.env.NODE_ENV || 'development'
//   });
// });

// // Page racine informative pour debug
// app.get('/', (req, res) => {
//   res.send(`
//     <!doctype html>
//     <html>
//       <head>
//         <meta charset="utf-8" />
//         <title>API - GSM Guinea Unlock Store</title>
//         <style>
//           body { font-family: Arial, sans-serif; padding: 2rem; background:#f7fafc; color:#2d3748 }
//           a { color:#2b6cb0 }
//           .box { background: #fff; padding: 1.5rem; border-radius: 8px; box-shadow: 0 2px 6px rgba(0,0,0,0.06); max-width:800px }
//         </style>
//       </head>
//       <body>
//         <div class="box">
//           <h1>GSM Guinea Unlock Store - Backend</h1>
//           <p>Server environment: <strong>${process.env.NODE_ENV || 'development'}</strong></p>
//           <ul>
//             <li><a href="/api">/api (API root)</a></li>
//             <li><a href="/health">/health (healthcheck)</a></li>
//             <li>Frontend dev: <a href="http://localhost:5173" target="_blank">localhost:5173</a> | <a href="http://localhost:5174" target="_blank">localhost:5174</a></li>
//           </ul>
//           <p>CORS géré globalement dans server.js</p>
//         </div>
//       </body>
//     </html>
//   `);
// });

// // Les statistiques du dashboard sont disponibles via GET /api/admin/dashboard-stats (protégé admin).

// // ✅ Routes API - CORS déjà appliqué dans server.js
// app.use('/api/auth', authRoutes);
// app.use('/api/users', userRoutes);
// app.use('/api/services', serviceRoutes);
// app.use('/api/orders', orderRoutes);
// app.use('/api/licenses', licenseRoutes);
// app.use('/api/payments', paymentRoutes);
// app.use('/api/support', supportRoutes);
// app.use('/api/notifications', notificationRoutes);
// app.use('/api/employee', employeeRoutes);
// app.use('/api/admin', adminRoutes);

// // Gestion des erreurs 404
// app.use('*', (req, res) => {
//   res.status(404).json({
//     status: 'error',
//     message: 'Route non trouvée',
//     path: req.originalUrl,
//     method: req.method
//   });
// });

// // Gestion des erreurs globales
// app.use((err, req, res, next) => {
//   console.error('Global Error Handler:', err.stack);
  
//   const statusCode = err.statusCode || 500;
//   const isProduction = process.env.NODE_ENV === 'production';
  
//   const errorResponse = {
//     status: 'error',
//     message: isProduction ? 'Une erreur est survenue sur le serveur' : err.message,
//     ...(!isProduction && { 
//       stack: err.stack,
//       details: err.details
//     })
//   };

//   res.status(statusCode).json(errorResponse);
// });

// // Export de l'application
// module.exports = app;
