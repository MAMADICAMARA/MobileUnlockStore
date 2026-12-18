'use strict';
// Transport des e-mails. send() ne lève jamais d'erreur : il dit si le message est parti.

const nodemailer = require('nodemailer');
const logger = require('./logger');

// Serveur en ligne : la vérification TLS y est toujours active, même si NODE_ENV a été oublié.
const isHosted = () => process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);

const siteName = () => process.env.EMAIL_FROM_NAME || 'GSM Facile';
const from = () => `"${siteName().replace(/"/g, '')}" <${process.env.GMAIL_USER || process.env.EMAIL_FROM}>`;

// Sur un poste de développement, un antivirus peut remplacer le certificat de Gmail : contrôle assoupli là seulement.
const smtp = (host, auth) => nodemailer.createTransport({
  host, port: 587, secure: false, requireTLS: true, auth, ...(isHosted() ? {} : { tls: { rejectUnauthorized: false } }),
});

let gmail = null;
const gmailTransport = () => {
  gmail = gmail || smtp('smtp.gmail.com', { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD });
  return gmail;
};

// Développement sans Gmail : boîte d'essai, l'e-mail se lit avec l'adresse affichée dans le terminal.
let trial = null;
const trialTransport = () => {
  trial = trial || nodemailer.createTestAccount()
    .then((account) => smtp('smtp.ethereal.email', { user: account.user, pass: account.pass }))
    .catch((err) => { trial = null; throw err; });
  return trial;
};

/** En test, rien ne part : les messages sont rangés ici. */
const outbox = [];

/** @returns {Promise<boolean>} le message est parti */
async function send({ to, subject, html, text }) {
  const message = { from: from(), to, subject, html: String(html), text };
  if (process.env.NODE_ENV === 'test') {
    outbox.push(message);
    return true;
  }
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    try {
      await gmailTransport().sendMail(message);
      logger.log('[EMAIL] Message envoyé');
      return true;
    } catch (err) {
      console.error(`[EMAIL] Gmail : ${err.message}`);
    }
  } else if (isHosted()) {
    console.error('[EMAIL] GMAIL_USER ou GMAIL_APP_PASSWORD manquant : e-mail non envoyé.');
  }
  if (isHosted()) return false;

  try {
    const info = await (await trialTransport()).sendMail(message);
    console.log(`\n📧 [EMAIL DEV] ${subject}\n   👉 ${nodemailer.getTestMessageUrl(info)}\n`);
    return true;
  } catch (err) {
    console.error(`[EMAIL] Boîte d'essai : ${err.message}`);
    return false;
  }
}

module.exports = { send, siteName, outbox };
