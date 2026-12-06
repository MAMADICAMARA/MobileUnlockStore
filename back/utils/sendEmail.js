// back/utils/sendEmail.js
'use strict';

const nodemailer = require('nodemailer');
const logger     = require('./logger');

const fmtNum  = (n)   => new Intl.NumberFormat('fr-FR').format(n);
const fmtDate = (d)   => {
  const dt = d ? new Date(d) : new Date();
  return dt.toLocaleDateString('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric' })
    + ' ' + dt.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' });
};
const siteName = () => process.env.EMAIL_FROM_NAME || 'GSM Facile';
const siteUrl  = () => process.env.FRONTEND_URL   || 'https://gsmfacile.com';

// ── Transporteur Gmail ────────────────────────────────────────────────────────
// tls.rejectUnauthorized=false en dev uniquement : certains proxys/antivirus locaux
// (Kaspersky, Zscaler…) injectent leur propre certificat root dans la chaîne TLS,
// ce qui fait échouer la vérification de Node.js avec "self-signed certificate".
// En production, la vérification reste activée.
const tlsDev = process.env.NODE_ENV !== 'production' ? { tls: { rejectUnauthorized: false } } : {};

let _transporter = null;
const getTransporter = () => {
  if (!_transporter) {
    // Port 587 + STARTTLS (préféré au port 465/SSL qui est souvent bloqué par les proxys)
    _transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
      ...tlsDev,
    });
  }
  return _transporter;
};
const FROM = () => `"${siteName()}" <${process.env.GMAIL_USER || process.env.EMAIL_FROM}>`;

// ── Transporteur Ethereal (développement local uniquement) ────────────────────
// Crée un compte temporaire Ethereal et affiche l'URL de prévisualisation dans
// le terminal. Aucun email n'est réellement envoyé — utile quand Gmail est
// bloqué en local ou que les credentials ne sont pas encore configurés.
let _etherealTransporter = null;
let _etherealPromise = null;
async function getEtherealTransporter() {
  if (_etherealTransporter) return _etherealTransporter;
  // Évite la création de plusieurs comptes si deux appels arrivent simultanément
  if (!_etherealPromise) {
    _etherealPromise = nodemailer.createTestAccount().then(testAccount => {
      _etherealTransporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: { user: testAccount.user, pass: testAccount.pass },
        ...tlsDev,
      });
      console.log('\n📧 [EMAIL DEV] Ethereal activé — prévisualisez vos emails sur https://ethereal.email');
      console.log(`   Compte : ${testAccount.user} / ${testAccount.pass}\n`);
      return _etherealTransporter;
    });
  }
  return _etherealPromise;
}

// ── Envoi ────────────────────────────────────────────────────────────────────
async function send({ to, subject, html, text }) {
  const isDev = process.env.NODE_ENV !== 'production';
  const hasGmail = process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD;

  // En production sans Gmail → erreur visible
  if (!hasGmail && !isDev) {
    console.error(`[EMAIL ERROR] GMAIL_USER / GMAIL_APP_PASSWORD manquants. Email non envoyé à ${to}`);
    return;
  }

  // Tenter Gmail si les credentials sont présents
  if (hasGmail) {
    try {
      await getTransporter().sendMail({ from: FROM(), to, subject, html, text });
      logger.log(`[EMAIL SENT] To: ${to} | ${subject}`);
      return;
    } catch (err) {
      // En dev, on bascule sur Ethereal ; en prod, on logue l'erreur
      console.error(`[EMAIL ERROR] Gmail: ${err.message}`);
      if (!isDev) return;
      console.warn('[EMAIL DEV] Bascule sur Ethereal (Gmail KO)…');
    }
  }

  // Dev sans Gmail (ou Gmail KO) → Ethereal
  try {
    const t = await getEtherealTransporter();
    const info = await t.sendMail({ from: FROM(), to, subject, html, text });
    const url = nodemailer.getTestMessageUrl(info);
    console.log(`\n📧 [EMAIL DEV] To: ${to}`);
    console.log(`   Sujet : ${subject}`);
    console.log(`   👉 Prévisualisation : ${url}\n`);
  } catch (err) {
    console.error(`[EMAIL ERROR] Ethereal: ${err.message}`);
  }
}

// ── Layout principal — card design ────────────────────────────────────────────
// Inspiré du pattern "ticket card" mais identité GSM Facile distincte :
//  • Header sombre (#0f172a) avec nom du site en blanc
//  • Cercle icône plein (pas en pointillés)
//  • Bleu profond (#1a56db), séparateur solide, bouton CTA plein
const layout = ({ lang = 'fr', iconBg = '#1a56db', iconSvg, label, title, subtitle,
                   resultBox, rows = [], cta, footerNote }) => {

  const site    = siteName();
  const rowsHtml = rows.map(([k, v]) => `
    <tr>
      <td style="padding:10px 0;font-size:13px;color:#6b7280;border-bottom:1px solid #f3f4f6;">${k}</td>
      <td style="padding:10px 0;font-size:13px;color:#111827;font-weight:600;text-align:right;border-bottom:1px solid #f3f4f6;">${v}</td>
    </tr>`).join('');

  const ctaHtml = cta ? `
    <div style="text-align:center;margin:28px 0 8px;">
      <a href="${cta.url}" style="display:inline-block;background:#1a56db;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 32px;border-radius:8px;letter-spacing:.3px;">${cta.label}</a>
    </div>` : '';

  const footer = footerNote || (lang === 'en'
    ? `This email was sent automatically by ${site}. Do not reply.`
    : `Cet email a été envoyé automatiquement par ${site}. Merci de ne pas répondre.`);

  return `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px;">
    <table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;">

      <!-- Header sombre -->
      <tr><td style="background:#0f172a;border-radius:12px 12px 0 0;padding:20px 32px;text-align:center;">
        <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.5px;">${site}</span>
      </td></tr>

      <!-- Corps de la carte -->
      <tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;padding:40px 36px 32px;">

        <!-- Icône -->
        <div style="text-align:center;margin-bottom:20px;">
          <span style="display:inline-flex;align-items:center;justify-content:center;width:60px;height:60px;border-radius:50%;background:${iconBg};">
            ${iconSvg}
          </span>
        </div>

        <!-- Label -->
        <p style="margin:0 0 8px;text-align:center;font-size:11px;font-weight:700;letter-spacing:1.5px;color:${iconBg};text-transform:uppercase;">${label}</p>

        <!-- Titre -->
        <h1 style="margin:0 0 10px;text-align:center;font-size:24px;font-weight:700;color:#0f172a;line-height:1.3;">${title}</h1>

        <!-- Sous-titre -->
        ${subtitle ? `<p style="margin:0 0 28px;text-align:center;font-size:14px;color:#64748b;line-height:1.6;">${subtitle}</p>` : ''}

        <!-- Bloc résultat (si présent) -->
        ${resultBox ? `
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #1a56db;border-radius:0 8px 8px 0;padding:16px 20px;margin:0 0 24px;">
          <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#94a3b8;">Résultat de votre commande</p>
          <p style="margin:0;font-size:14px;color:#1e293b;line-height:1.6;">${resultBox}</p>
        </div>` : ''}

        <!-- Séparateur -->
        ${rows.length ? `<hr style="border:none;border-top:1px solid #e2e8f0;margin:0 0 20px;">` : ''}

        <!-- Tableau de détails -->
        ${rows.length ? `<table width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>` : ''}

        <!-- CTA -->
        ${ctaHtml}

        <!-- Note de bas de carte -->
        <p style="margin:24px 0 0;text-align:center;font-size:12px;color:#94a3b8;">
          ${lang === 'en' ? 'Thank you for your trust.' : 'Merci de votre confiance.'}
        </p>

      </td></tr>

      <!-- Footer -->
      <tr><td style="padding:16px 0 0;text-align:center;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">${footer}</p>
        <p style="margin:6px 0 0;font-size:11px;color:#94a3b8;">© ${new Date().getFullYear()} ${site}</p>
      </td></tr>

    </table>
  </td></tr></table>
</body></html>`;
};

// SVG icons inline (blanc sur fond coloré)
const ICON = {
  check: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  clock: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  x:     `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  money: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
  user:  `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  plus:  `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  lock:  `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
};

// ── Filtrer les données de livraison ──────────────────────────────────────────
const HIDDEN_KEYS = /provider|fournisseur|api|webhook|internal|ref|id$/i;
function formatDeliveryResult(data) {
  if (!data) return null;
  if (typeof data === 'string') return data.trim().slice(0, 800) || null;
  const entries = Object.entries(data)
    .filter(([k]) => !HIDDEN_KEYS.test(k))
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  if (!entries.length) return null;
  return entries.map(([k, v]) => `<strong>${k}</strong>&nbsp;:&nbsp;${String(v)}`).join('<br>');
}

// ════════════════════════════════════════════════════════════════════════════════
// 1. BIENVENUE
// ════════════════════════════════════════════════════════════════════════════════
async function sendWelcome(user) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;

  const html = layout({
    lang,
    iconBg:   '#1a56db',
    iconSvg:  ICON.user,
    label:    lang === 'en' ? 'Welcome' : 'Bienvenue',
    title:    lang === 'en' ? `Welcome, ${name}!` : `Bienvenue, ${name} !`,
    subtitle: lang === 'en'
      ? 'Your account has been created. You can now top up your balance and place orders.'
      : 'Votre compte a bien été créé. Vous pouvez dès maintenant recharger votre solde et passer des commandes.',
    cta: { url: `${siteUrl()}/login`, label: lang === 'en' ? 'Access my account' : 'Accéder à mon compte' },
  });

  await send({
    to: user.email,
    subject: lang === 'en' ? `Welcome to ${siteName()}!` : `Bienvenue sur ${siteName()} !`,
    html,
    text: lang === 'en' ? `Welcome to ${siteName()}, ${name}!` : `Bienvenue sur ${siteName()}, ${name} !`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 2. OTP CONNEXION (inactivité > 4h)
// ════════════════════════════════════════════════════════════════════════════════
async function sendEmailOTP(user, otp) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;

  const html = layout({
    lang,
    iconBg:   '#7c3aed',
    iconSvg:  ICON.lock,
    label:    lang === 'en' ? 'Security verification' : 'Vérification de sécurité',
    title:    lang === 'en' ? 'Your verification code' : 'Votre code de vérification',
    subtitle: lang === 'en'
      ? `Hi ${name}, a sign-in attempt was detected on your account after a period of inactivity.`
      : `Bonjour ${name}, une tentative de connexion a été détectée après une période d'inactivité.`,
    resultBox: `
      <div style="text-align:center;padding:8px 0 4px;">
        <span style="font-size:36px;font-weight:800;letter-spacing:14px;color:#1a56db;">${otp}</span>
      </div>
      <p style="margin:10px 0 0;text-align:center;font-size:12px;color:#ef4444;font-weight:600;">
        ${lang === 'en' ? '⚠️ Valid 15 minutes only — never share it.' : '⚠️ Valable 15 minutes — ne le communiquez jamais.'}
      </p>`,
    footerNote: lang === 'en'
      ? `${siteName()} will never ask for this code. If you did not request it, ignore this email.`
      : `${siteName()} ne vous demandera jamais ce code. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.`,
  });

  await send({
    to: user.email,
    subject: lang === 'en' ? `[${siteName()}] Your security code` : `[${siteName()}] Votre code de sécurité`,
    html,
    text: lang === 'en' ? `Your ${siteName()} code: ${otp}  —  Valid 15 min.` : `Votre code ${siteName()} : ${otp}  —  Valable 15 min.`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 3. CONFIRMATION COMMANDE (email envoyé à l'utilisateur à la création)
// ════════════════════════════════════════════════════════════════════════════════
async function sendOrderConfirmation(user, { orderId, serviceName, amount, quantity, date }) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;
  const ref  = String(orderId).slice(-6).toUpperCase();

  const rows = [
    [lang === 'en' ? 'Reference'      : 'Référence',      `#${ref}`],
    [lang === 'en' ? 'Service'        : 'Service',         serviceName],
    ...(quantity > 1 ? [[lang === 'en' ? 'Quantity' : 'Quantité', String(quantity)]] : []),
    [lang === 'en' ? 'Date'           : 'Date',            fmtDate(date)],
    [lang === 'en' ? 'Amount charged' : 'Montant débité',  `${fmtNum(amount)} FG`],
  ];

  const html = layout({
    lang,
    iconBg:   '#1a56db',
    iconSvg:  ICON.clock,
    label:    lang === 'en' ? 'Order received' : 'Commande reçue',
    title:    lang === 'en' ? `Order received, ${name}.` : `Commande bien reçue, ${name}.`,
    subtitle: lang === 'en'
      ? `Your order <strong>"${serviceName}"</strong> is registered and being processed.`
      : `Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> est enregistrée et en cours de traitement.`,
    rows,
    cta: { url: `${siteUrl()}/orders`, label: lang === 'en' ? 'View my order' : 'Voir ma commande' },
    footerNote: lang === 'en'
      ? `You will receive an email as soon as your order is completed.`
      : `Vous recevrez un email dès que votre commande sera traitée.`,
  });

  await send({
    to: user.email,
    subject: lang === 'en' ? `Order received — ${siteName()}` : `Commande bien reçue — ${siteName()}`,
    html,
    text: lang === 'en'
      ? `Your order "${serviceName}" (${fmtNum(amount)} FG) has been registered.`
      : `Votre commande "${serviceName}" (${fmtNum(amount)} FG) a bien été enregistrée.`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 4. STATUT COMMANDE (mis à jour par admin ou moteur auto)
// options: { deliveryData?, replay? }
// ════════════════════════════════════════════════════════════════════════════════
async function sendOrderStatus(user, serviceName, status, options = {}) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;
  const { deliveryData, replay } = options;

  const configs = {
    'Terminé': {
      iconBg: '#16a34a', iconSvg: ICON.check,
      fr: { label: 'Commande terminée', title: `C'est fait, ${name}.`,
            sub: `Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> a été livrée. Voici la réponse :`,
            subNoData: `Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> a été traitée avec succès.`,
            subject: `Commande traitée — ${siteName()}` },
      en: { label: 'Order completed', title: `Done, ${name}.`,
            sub: `Your order <strong>"${serviceName}"</strong> has been delivered. Here is the result:`,
            subNoData: `Your order <strong>"${serviceName}"</strong> was processed successfully.`,
            subject: `Order completed — ${siteName()}` },
    },
    'Annulé': {
      iconBg: '#6b7280', iconSvg: ICON.x,
      fr: { label: 'Commande annulée', title: 'Commande annulée.',
            sub: `Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> a été annulée. Si un montant avait été débité, il a été remboursé sur votre solde.`,
            subject: `Commande annulée — ${siteName()}` },
      en: { label: 'Order cancelled', title: 'Order cancelled.',
            sub: `Your order <strong>"${serviceName}"</strong> was cancelled. Any charged amount has been refunded to your balance.`,
            subject: `Order cancelled — ${siteName()}` },
    },
    'Échoué': {
      iconBg: '#dc2626', iconSvg: ICON.x,
      fr: { label: 'Commande non traitée', title: 'Commande non traitée.',
            sub: `Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> n'a pas pu être traitée. Votre solde a été intégralement remboursé. Vous pouvez passer une nouvelle commande ou contacter notre support.`,
            subject: `Commande non traitée — ${siteName()}` },
      en: { label: 'Order failed', title: 'Order could not be processed.',
            sub: `Your order <strong>"${serviceName}"</strong> could not be processed. Your balance has been fully refunded. You may place a new order or contact our support.`,
            subject: `Order failed — ${siteName()}` },
    },
    'Rejeté': {
      iconBg: '#ea580c', iconSvg: ICON.x,
      fr: { label: 'Commande non aboutie', title: 'Commande non aboutie.',
            sub: `Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> n'a pas pu être complétée. Votre solde a été intégralement remboursé. Pour toute question, notre support est disponible.`,
            subject: `Commande non aboutie — ${siteName()}` },
      en: { label: 'Order unsuccessful', title: 'Order unsuccessful.',
            sub: `Your order <strong>"${serviceName}"</strong> could not be completed. Your balance has been fully refunded. Feel free to contact our support.`,
            subject: `Order unsuccessful — ${siteName()}` },
    },
    'Remboursé': {
      iconBg: '#0891b2', iconSvg: ICON.money,
      fr: { label: 'Remboursement effectué', title: 'Votre solde a été remboursé.',
            sub: `Suite à un problème lors du traitement de votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong>, nous avons procédé au remboursement. Le montant a été crédité sur votre solde.`,
            subject: `Remboursement effectué — ${siteName()}` },
      en: { label: 'Refund processed', title: 'Your balance has been refunded.',
            sub: `Due to an issue with your order <strong>"${serviceName}"</strong>, a refund has been issued. The amount has been credited back to your balance.`,
            subject: `Refund processed — ${siteName()}` },
    },
  };

  const cfg = configs[status];
  if (!cfg) return;
  const t = cfg[lang] || cfg['fr'];

  const resultStr = formatDeliveryResult(deliveryData) || formatDeliveryResult(replay);
  const hasResult = status === 'Terminé' && resultStr;

  const html = layout({
    lang,
    iconBg:    cfg.iconBg,
    iconSvg:   cfg.iconSvg,
    label:     t.label,
    title:     t.title,
    subtitle:  hasResult ? t.sub : (t.subNoData || t.sub),
    resultBox: hasResult ? resultStr : null,
    cta: { url: `${siteUrl()}/orders`, label: lang === 'en' ? 'View my orders' : 'Voir mes commandes' },
  });

  await send({ to: user.email, subject: t.subject, html, text: `${t.title} — ${serviceName}` });
}

// ════════════════════════════════════════════════════════════════════════════════
// 5. RECHARGE AUTOMATIQUE (paiement confirmé)
// ════════════════════════════════════════════════════════════════════════════════
async function sendRecharge(user, amount) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;

  const rows = [
    [lang === 'en' ? 'Amount credited' : 'Montant crédité', `+${fmtNum(amount)} FG`],
    [lang === 'en' ? 'Date'            : 'Date',            fmtDate()],
  ];

  const html = layout({
    lang,
    iconBg:   '#16a34a',
    iconSvg:  ICON.plus,
    label:    lang === 'en' ? 'Balance credited' : 'Recharge confirmée',
    title:    lang === 'en' ? `Your balance has been credited, ${name}.` : `Votre solde a été crédité, ${name}.`,
    subtitle: lang === 'en'
      ? 'Your payment has been confirmed. You can now place orders on our platform.'
      : 'Votre paiement a bien été confirmé. Vous pouvez dès maintenant passer des commandes.',
    rows,
    cta: { url: `${siteUrl()}/services`, label: lang === 'en' ? 'Place an order' : 'Passer une commande' },
  });

  await send({
    to: user.email,
    subject: lang === 'en' ? `Balance credited — ${siteName()}` : `Solde rechargé — ${siteName()}`,
    html,
    text: lang === 'en'
      ? `+${fmtNum(amount)} GNF credited to your ${siteName()} balance.`
      : `+${fmtNum(amount)} FG crédités sur votre solde ${siteName()}.`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 6. RECHARGE MANUELLE ADMIN
// ════════════════════════════════════════════════════════════════════════════════
async function sendAdminRecharge(user, amount, newBalance) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;

  const rows = [
    [lang === 'en' ? 'Amount added'  : 'Montant ajouté',   `+${fmtNum(amount)} FG`],
    [lang === 'en' ? 'New balance'   : 'Nouveau solde',     `${fmtNum(newBalance)} FG`],
    [lang === 'en' ? 'Date'          : 'Date',              fmtDate()],
  ];

  const html = layout({
    lang,
    iconBg:   '#16a34a',
    iconSvg:  ICON.plus,
    label:    lang === 'en' ? 'Balance updated' : 'Solde mis à jour',
    title:    lang === 'en' ? `Your balance has been updated, ${name}.` : `Votre solde a été mis à jour, ${name}.`,
    subtitle: lang === 'en'
      ? `Your ${siteName()} account has been credited by an administrator.`
      : `Votre compte ${siteName()} a été crédité par un administrateur.`,
    rows,
    cta: { url: `${siteUrl()}/services`, label: lang === 'en' ? 'Place an order' : 'Passer une commande' },
  });

  await send({
    to: user.email,
    subject: lang === 'en' ? `Balance updated — ${siteName()}` : `Solde mis à jour — ${siteName()}`,
    html,
    text: lang === 'en'
      ? `+${fmtNum(amount)} GNF. New balance: ${fmtNum(newBalance)} GNF.`
      : `+${fmtNum(amount)} FG. Nouveau solde : ${fmtNum(newBalance)} FG.`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 7. ALERTE ADMIN — NOUVELLE COMMANDE
// Design délibérément distinct : fond sombre, header ambre, layout dense, ton pro
// ════════════════════════════════════════════════════════════════════════════════
async function sendAdminNewOrder({ clientName, clientEmail, serviceName, amount, quantity, orderId, date }) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) return;

  const ref  = String(orderId).slice(-8).toUpperCase();
  const fmtd = fmtDate(date);
  const qty  = quantity > 1 ? ` × ${quantity}` : '';
  const site = siteName();

  const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0f172a;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px;">
    <table width="540" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;">

      <!-- Header accent ambre (couleur différente des emails clients) -->
      <tr><td style="background:#f59e0b;border-radius:12px 12px 0 0;padding:14px 28px;">
        <span style="color:#0f172a;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;">🛒 &nbsp;Nouvelle commande — ${site}</span>
      </td></tr>

      <!-- Corps sombre -->
      <tr><td style="background:#1e293b;border-radius:0 0 12px 12px;padding:28px 32px;">

        <!-- Montant en vedette -->
        <div style="text-align:center;margin-bottom:28px;padding:20px 0;border-bottom:1px solid #334155;">
          <p style="margin:0 0 4px;font-size:11px;color:#94a3b8;letter-spacing:1px;text-transform:uppercase;">Montant débité</p>
          <p style="margin:0;font-size:40px;font-weight:800;color:#f59e0b;line-height:1.1;">${fmtNum(amount)}&nbsp;<span style="font-size:18px;font-weight:600;color:#64748b;">FG</span></p>
        </div>

        <!-- Détails -->
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;white-space:nowrap;">Client</td>
            <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#f1f5f9;border-bottom:1px solid #334155;">${clientName}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;">Email</td>
            <td style="padding:10px 12px;font-size:13px;color:#94a3b8;border-bottom:1px solid #334155;">${clientEmail}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;">Service</td>
            <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#f1f5f9;border-bottom:1px solid #334155;">${serviceName}${qty}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;">Référence</td>
            <td style="padding:10px 12px;font-size:13px;font-family:monospace;color:#a5b4fc;border-bottom:1px solid #334155;">#${ref}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;">Date</td>
            <td style="padding:10px 12px;font-size:13px;color:#94a3b8;">${fmtd}</td>
          </tr>
        </table>

        <!-- CTA -->
        <div style="text-align:center;margin:28px 0 8px;">
          <a href="${siteUrl()}/admin/orders" style="display:inline-block;background:#f59e0b;color:#0f172a;text-decoration:none;font-size:13px;font-weight:800;padding:11px 28px;border-radius:8px;letter-spacing:.5px;">Voir dans le dashboard →</a>
        </div>

      </td></tr>

      <tr><td style="padding:14px 0;text-align:center;">
        <p style="margin:0;font-size:11px;color:#475569;">Alerte automatique ${site} · Ne pas répondre</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;

  await send({
    to: adminEmail,
    subject: `🛒 Nouvelle commande — ${clientName} — ${fmtNum(amount)} FG`,
    html,
    text: `Nouvelle commande: ${clientName} (${clientEmail}) — ${serviceName}${qty} — ${fmtNum(amount)} FG — Réf #${ref}`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 0. VÉRIFICATION EMAIL À L'INSCRIPTION
// ════════════════════════════════════════════════════════════════════════════════
async function sendEmailVerification(user, code) {
  const lang = user.language || 'fr';
  const name = user.name || user.email;

  const html = layout({
    lang,
    iconBg:   '#1a56db',
    iconSvg:  ICON.lock,
    label:    lang === 'en' ? 'Email verification' : 'Vérification de votre email',
    title:    lang === 'en' ? 'Confirm your email address' : 'Confirmez votre adresse email',
    subtitle: lang === 'en'
      ? `Hi ${name}! To activate your ${siteName()} account, please enter the code below.`
      : `Bonjour ${name} ! Pour activer votre compte ${siteName()}, saisissez le code ci-dessous.`,
    resultBox: `
      <div style="text-align:center;padding:8px 0 4px;">
        <span style="font-size:36px;font-weight:800;letter-spacing:14px;color:#1a56db;">${code}</span>
      </div>
      <p style="margin:10px 0 0;text-align:center;font-size:12px;color:#ef4444;font-weight:600;">
        ${lang === 'en' ? '⏱ Valid 15 minutes only.' : '⏱ Valable 15 minutes uniquement.'}
      </p>`,
    footerNote: lang === 'en'
      ? `If you did not create an account on ${siteName()}, you can ignore this email.`
      : `Si vous n'avez pas créé de compte sur ${siteName()}, ignorez cet email.`,
  });

  await send({
    to: user.email,
    subject: lang === 'en'
      ? `[${siteName()}] Confirm your email address`
      : `[${siteName()}] Confirmez votre adresse email`,
    html,
    text: lang === 'en'
      ? `Your ${siteName()} verification code: ${code}  —  Valid 15 min.`
      : `Votre code de vérification ${siteName()} : ${code}  —  Valable 15 min.`,
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// 8. MESSAGE DE CONTACT (formulaire public /contact)
// ════════════════════════════════════════════════════════════════════════════════
async function sendContactMessage({ name, email, subject, message }) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) {
    console.warn('[CONTACT] ADMIN_EMAIL non défini — email non envoyé.');
    return;
  }

  const site = siteName();
  const escaped = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const msgHtml = escaped(message).replace(/\n/g, '<br>');

  const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0f172a;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px;">
    <table width="540" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;">
      <tr><td style="background:#1a56db;border-radius:12px 12px 0 0;padding:14px 28px;">
        <span style="color:#fff;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;">✉️ &nbsp;Message de contact — ${escaped(site)}</span>
      </td></tr>
      <tr><td style="background:#1e293b;border-radius:0 0 12px 12px;padding:28px 32px;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;white-space:nowrap;">De</td>
            <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#f1f5f9;border-bottom:1px solid #334155;">${escaped(name)}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;">Email</td>
            <td style="padding:10px 12px;font-size:13px;color:#94a3b8;border-bottom:1px solid #334155;">${escaped(email)}</td>
          </tr>
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;">Sujet</td>
            <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#f1f5f9;border-bottom:1px solid #334155;">${escaped(subject)}</td>
          </tr>
        </table>
        <div style="margin-top:20px;padding:16px;background:#0f172a;border-radius:8px;border:1px solid #334155;">
          <p style="margin:0;font-size:14px;color:#cbd5e1;line-height:1.7;">${msgHtml}</p>
        </div>
        <div style="text-align:center;margin:24px 0 8px;">
          <a href="mailto:${escaped(email)}?subject=Re: ${escaped(subject)}" style="display:inline-block;background:#1a56db;color:#fff;text-decoration:none;font-size:13px;font-weight:800;padding:11px 28px;border-radius:8px;letter-spacing:.5px;">Répondre à ${escaped(name)} →</a>
        </div>
      </td></tr>
      <tr><td style="padding:14px 0;text-align:center;">
        <p style="margin:0;font-size:11px;color:#475569;">Alerte automatique ${escaped(site)} · Ne pas répondre à cet email</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;

  await send({
    to: adminEmail,
    subject: `✉️ [Contact] ${name} — ${subject}`,
    html,
    text: `De: ${name} (${email})\nSujet: ${subject}\n\n${message}`,
  });
}

module.exports = {
  sendWelcome,
  sendEmailVerification,
  sendEmailOTP,
  sendOrderConfirmation,
  sendOrderStatus,
  sendRecharge,
  sendAdminRecharge,
  sendAdminNewOrder,
  sendContactMessage,
};
