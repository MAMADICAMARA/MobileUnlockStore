'use strict';
// Textes des e-mails. Le HTML passe toujours par `h` (utils/html.js), qui échappe ce qui vient des personnes.
// Chaque fonction rend true quand le message est parti.

const { h, multiline } = require('./html');
const { send, siteName } = require('./mailer');

const fmtNum = (n) => new Intl.NumberFormat('fr-FR').format(n);
const fmtDate = (d) => {
  const date = d ? new Date(d) : new Date();
  return `${date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};
const link = (path) => `${(process.env.FRONTEND_URL || 'https://gsmfacile.com').replace(/\/+$/, '')}${path}`;

const nameOf = (user) => user.name || user.email;

// Icônes blanches sur fond coloré
const stroke = (inner, width = '2') => h`<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const ICON = {
  check: stroke(h`<polyline points="20 6 9 17 4 12"/>`, '2.5'),
  clock: stroke(h`<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`),
  x: stroke(h`<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>`, '2.5'),
  money: stroke(h`<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>`),
  user: stroke(h`<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>`),
  plus: stroke(h`<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>`, '2.5'),
  lock: stroke(h`<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`),
  message: stroke(h`<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>`),
};

// ─── Gabarit des e-mails aux clients ──────────────────────────────────────────
const resultBlock = (title, content) => h`
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #1a56db;border-radius:0 8px 8px 0;padding:16px 20px;margin:0 0 24px;">
          ${title && h`<p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#94a3b8;">${title}</p>`}
          <div style="margin:0;font-size:14px;color:#1e293b;line-height:1.6;">${content}</div>
        </div>`;

const detailRow = ([label, value]) => h`
    <tr>
      <td style="padding:10px 0;font-size:13px;color:#6b7280;border-bottom:1px solid #f3f4f6;">${label}</td>
      <td style="padding:10px 0;font-size:13px;color:#111827;font-weight:600;text-align:right;border-bottom:1px solid #f3f4f6;">${value}</td>
    </tr>`;

function layout({ lang, iconBg = '#1a56db', icon, label, title, subtitle, box, rows = [], cta, footer }) {
  const site = siteName();
  const note = footer || (lang === 'en'
    ? `This email was sent automatically by ${site}. Do not reply.`
    : `Cet email a été envoyé automatiquement par ${site}. Merci de ne pas répondre.`);
  return h`<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px;">
    <table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;">
      <tr><td style="background:#0f172a;border-radius:12px 12px 0 0;padding:20px 32px;text-align:center;">
        <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.5px;">${site}</span>
      </td></tr>
      <tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;padding:40px 36px 32px;">
        <div style="text-align:center;margin-bottom:20px;">
          <span style="display:inline-flex;align-items:center;justify-content:center;width:60px;height:60px;border-radius:50%;background:${iconBg};">${icon}</span>
        </div>
        <p style="margin:0 0 8px;text-align:center;font-size:11px;font-weight:700;letter-spacing:1.5px;color:${iconBg};text-transform:uppercase;">${label}</p>
        <h1 style="margin:0 0 10px;text-align:center;font-size:24px;font-weight:700;color:#0f172a;line-height:1.3;">${title}</h1>
        ${subtitle && h`<p style="margin:0 0 28px;text-align:center;font-size:14px;color:#64748b;line-height:1.6;">${subtitle}</p>`}
        ${box}
        ${rows.length > 0 && h`<hr style="border:none;border-top:1px solid #e2e8f0;margin:0 0 20px;"><table width="100%" cellpadding="0" cellspacing="0">${rows.map(detailRow)}</table>`}
        ${cta && h`
        <div style="text-align:center;margin:28px 0 8px;">
          <a href="${cta.url}" style="display:inline-block;background:#1a56db;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 32px;border-radius:8px;letter-spacing:.3px;">${cta.label}</a>
        </div>`}
        <p style="margin:24px 0 0;text-align:center;font-size:12px;color:#94a3b8;">${lang === 'en' ? 'Thank you for your trust.' : 'Merci de votre confiance.'}</p>
      </td></tr>
      <tr><td style="padding:16px 0 0;text-align:center;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">${note}</p>
        <p style="margin:6px 0 0;font-size:11px;color:#94a3b8;">© ${new Date().getFullYear()} ${site}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

/** E-mail à un client, dans sa langue. `fr` et `en` : { subject, text, ...contenu du gabarit }. */
async function sendToUser(user, shared, texts) {
  const lang = user.language === 'en' ? 'en' : 'fr';
  const { subject, text, ...content } = texts[lang];
  return send({ to: user.email, subject, text, html: layout({ lang, ...shared, ...content }) });
}

// ─── Compte ──────────────────────────────────────────────────────────────────
function sendWelcome(user) {
  const name = nameOf(user);
  const site = siteName();
  return sendToUser(user, { icon: ICON.user }, {
    fr: {
      subject: `Bienvenue sur ${site} !`, text: `Bienvenue sur ${site}, ${name} !`,
      label: 'Bienvenue', title: `Bienvenue, ${name} !`,
      subtitle: 'Votre compte a bien été créé. Vous pouvez dès maintenant recharger votre solde et passer des commandes.',
      cta: { url: link('/login'), label: 'Accéder à mon compte' },
    },
    en: {
      subject: `Welcome to ${site}!`, text: `Welcome to ${site}, ${name}!`,
      label: 'Welcome', title: `Welcome, ${name}!`,
      subtitle: 'Your account has been created. You can now top up your balance and place orders.',
      cta: { url: link('/login'), label: 'Access my account' },
    },
  });
}

const codeBox = (code, warning) => resultBlock(null, h`
      <div style="text-align:center;padding:8px 0 4px;">
        <span style="font-size:36px;font-weight:800;letter-spacing:14px;color:#1a56db;">${code}</span>
      </div>
      <p style="margin:10px 0 0;text-align:center;font-size:12px;color:#ef4444;font-weight:600;">${warning}</p>`);

function sendEmailVerification(user, code) {
  const name = nameOf(user);
  const site = siteName();
  return sendToUser(user, { icon: ICON.lock }, {
    fr: {
      subject: `[${site}] Confirmez votre adresse email`, text: `Votre code de vérification ${site} : ${code}  —  Valable 15 min.`,
      label: 'Vérification de votre email', title: 'Confirmez votre adresse email',
      subtitle: `Bonjour ${name} ! Pour activer votre compte ${site}, saisissez le code ci-dessous.`,
      box: codeBox(code, '⏱ Valable 15 minutes uniquement.'),
      footer: `Si vous n'avez pas créé de compte sur ${site}, ignorez cet email.`,
    },
    en: {
      subject: `[${site}] Confirm your email address`, text: `Your ${site} verification code: ${code}  —  Valid 15 min.`,
      label: 'Email verification', title: 'Confirm your email address',
      subtitle: `Hi ${name}! To activate your ${site} account, please enter the code below.`,
      box: codeBox(code, '⏱ Valid 15 minutes only.'),
      footer: `If you did not create an account on ${site}, you can ignore this email.`,
    },
  });
}

/** Inscription tentée avec une adresse déjà utilisée : seul son propriétaire l'apprend. */
function sendAccountExists(user) {
  const site = siteName();
  const cta = (label) => ({ url: link('/login'), label });
  return sendToUser(user, { icon: ICON.user }, {
    fr: {
      subject: `[${site}] Vous avez déjà un compte`, text: `Vous avez déjà un compte ${site} avec cette adresse. Connexion : ${link('/login')}`,
      label: 'Inscription', title: 'Vous avez déjà un compte',
      subtitle: `Une inscription vient d'être demandée avec cette adresse. Vous avez déjà un compte ${site} : connectez-vous, ou choisissez « Mot de passe oublié » si besoin.`,
      cta: cta('Me connecter'),
      footer: 'Si vous n\'êtes pas à l\'origine de cette demande, ignorez cet email : rien n\'a changé sur votre compte.',
    },
    en: {
      subject: `[${site}] You already have an account`, text: `You already have a ${site} account with this address. Sign in: ${link('/login')}`,
      label: 'Sign up', title: 'You already have an account',
      subtitle: `A sign-up was just requested with this address. You already have a ${site} account: sign in, or choose "Forgot password" if needed.`,
      cta: cta('Sign in'),
      footer: 'If this was not you, ignore this email: nothing has changed on your account.',
    },
  });
}

function sendEmailOTP(user, otp) {
  const name = nameOf(user);
  const site = siteName();
  return sendToUser(user, { icon: ICON.lock, iconBg: '#7c3aed' }, {
    fr: {
      subject: `[${site}] Votre code de sécurité`, text: `Votre code ${site} : ${otp}  —  Valable 15 min.`,
      label: 'Vérification de sécurité', title: 'Votre code de vérification',
      subtitle: `Bonjour ${name}, une connexion à votre compte vient d'être demandée avec votre mot de passe.`,
      box: codeBox(otp, '⚠️ Valable 15 minutes — ne le communiquez jamais.'),
      footer: `${site} ne vous demandera jamais ce code. Si vous n'êtes pas à l'origine de cette demande, changez votre mot de passe.`,
    },
    en: {
      subject: `[${site}] Your security code`, text: `Your ${site} code: ${otp}  —  Valid 15 min.`,
      label: 'Security verification', title: 'Your verification code',
      subtitle: `Hi ${name}, a sign-in to your account was just requested with your password.`,
      box: codeBox(otp, '⚠️ Valid 15 minutes only — never share it.'),
      footer: `${site} will never ask for this code. If you did not request it, change your password.`,
    },
  });
}

function sendPasswordReset(user, token) {
  const name = nameOf(user);
  const site = siteName();
  const url = link(`/reset-password#${token}`); // après « # » : jamais transmis à un serveur, donc absent de ses journaux
  return sendToUser(user, { icon: ICON.lock }, {
    fr: {
      subject: `[${site}] Choisir un nouveau mot de passe`, text: `Choisissez un nouveau mot de passe (lien valable 30 minutes) : ${url}`,
      label: 'Mot de passe oublié', title: 'Choisissez un nouveau mot de passe',
      subtitle: `Bonjour ${name}, cliquez sur le bouton ci-dessous. Le lien est valable 30 minutes et ne sert qu'une fois.`,
      cta: { url, label: 'Choisir un mot de passe' },
      footer: 'Si vous n\'avez rien demandé, ignorez cet email : votre mot de passe ne change pas.',
    },
    en: {
      subject: `[${site}] Choose a new password`, text: `Choose a new password (link valid for 30 minutes): ${url}`,
      label: 'Forgot password', title: 'Choose a new password',
      subtitle: `Hi ${name}, use the button below. The link is valid for 30 minutes and works only once.`,
      cta: { url, label: 'Choose a password' },
      footer: 'If you did not ask for this, ignore this email: your password stays the same.',
    },
  });
}

// ─── Commandes ───────────────────────────────────────────────────────────────
const orderLink = (orderId) => link(orderId ? `/client/orders/${orderId}` : '/client/orders');

function sendOrderConfirmation(user, { orderId, serviceName, amount, quantity, date }) {
  const name = nameOf(user);
  const site = siteName();
  const ref = `#${String(orderId).slice(-6).toUpperCase()}`;
  const price = `${fmtNum(amount)} FG`;
  const url = orderLink(orderId);
  return sendToUser(user, { icon: ICON.clock }, {
    fr: {
      subject: `Commande bien reçue — ${site}`, text: `Votre commande "${serviceName}" (${price}) a bien été enregistrée.`,
      label: 'Commande reçue', title: `Commande bien reçue, ${name}.`,
      subtitle: h`Votre commande <strong>«&nbsp;${serviceName}&nbsp;»</strong> est enregistrée et en cours de traitement.`,
      rows: [['Référence', ref], ['Service', serviceName], ...(quantity > 1 ? [['Quantité', quantity]] : []), ['Date', fmtDate(date)], ['Montant débité', price]],
      cta: { url, label: 'Voir ma commande' },
      footer: 'Vous recevrez un email dès que votre commande sera traitée.',
    },
    en: {
      subject: `Order received — ${site}`, text: `Your order "${serviceName}" (${price}) has been registered.`,
      label: 'Order received', title: `Order received, ${name}.`,
      subtitle: h`Your order <strong>"${serviceName}"</strong> is registered and being processed.`,
      rows: [['Reference', ref], ['Service', serviceName], ...(quantity > 1 ? [['Quantity', quantity]] : []), ['Date', fmtDate(date)], ['Amount charged', price]],
      cta: { url, label: 'View my order' },
      footer: 'You will receive an email as soon as your order is completed.',
    },
  });
}

// Champs techniques jamais montrés au client
const HIDDEN_KEYS = /provider|fournisseur|api|webhook|internal|ref|id$/i;
function formatDelivery(data) {
  if (!data) return null;
  if (typeof data === 'string') return data.trim() ? multiline(data.trim().slice(0, 800)) : null;
  const entries = Object.entries(data).filter(([k, v]) => !HIDDEN_KEYS.test(k) && v !== null && v !== undefined && String(v).trim() !== '');
  return entries.length ? h`${entries.map(([k, v]) => h`<strong>${k}</strong>&nbsp;:&nbsp;${v}<br>`)}` : null;
}

/** Textes par statut. `refunded` : montant réellement recrédité (0 tant que l'argent n'est pas rendu). */
function statusTexts(status, { service, name, refunded, delivered }) {
  const fr = h`<strong>«&nbsp;${service}&nbsp;»</strong>`;
  const en = h`<strong>"${service}"</strong>`;
  const creditedFr = refunded > 0 && ` ${fmtNum(refunded)} FG ont été recrédités sur votre solde.`;
  const creditedEn = refunded > 0 && ` ${fmtNum(refunded)} FG have been credited back to your balance.`;
  switch (status) {
    case 'Terminé': return {
      iconBg: '#16a34a', icon: ICON.check,
      fr: { label: 'Commande terminée', title: `C'est fait, ${name}.`, subject: 'Commande traitée', subtitle: delivered ? h`Votre commande ${fr} a été livrée. Voici la réponse :` : h`Votre commande ${fr} a été traitée avec succès.` },
      en: { label: 'Order completed', title: `Done, ${name}.`, subject: 'Order completed', subtitle: delivered ? h`Your order ${en} has been delivered. Here is the result:` : h`Your order ${en} was processed successfully.` },
    };
    case 'Annulé': return {
      iconBg: '#6b7280', icon: ICON.x,
      fr: { label: 'Commande annulée', title: 'Commande annulée.', subject: 'Commande annulée', subtitle: h`Votre commande ${fr} a été annulée.${creditedFr}` },
      en: { label: 'Order cancelled', title: 'Order cancelled.', subject: 'Order cancelled', subtitle: h`Your order ${en} was cancelled.${creditedEn}` },
    };
    case 'Remboursé': return {
      iconBg: '#0891b2', icon: ICON.money,
      fr: { label: 'Remboursement effectué', title: 'Votre solde a été remboursé.', subject: 'Remboursement effectué', subtitle: h`Votre commande ${fr} n'a pas pu aboutir.${creditedFr}` },
      en: { label: 'Refund processed', title: 'Your balance has been refunded.', subject: 'Refund processed', subtitle: h`Your order ${en} could not be completed.${creditedEn}` },
    };
    case 'Échoué':
    case 'Rejeté': return { // l'argent n'est pas encore rendu : ne jamais écrire le contraire
      iconBg: '#dc2626', icon: ICON.x,
      fr: { label: 'Commande non aboutie', title: 'Commande non aboutie.', subject: 'Commande non aboutie', subtitle: h`Votre commande ${fr} n'a pas pu être réalisée. Notre équipe l'examine et revient vers vous.` },
      en: { label: 'Order unsuccessful', title: 'Order unsuccessful.', subject: 'Order unsuccessful', subtitle: h`Your order ${en} could not be completed. Our team is looking into it and will get back to you.` },
    };
    default: return null;
  }
}

/** @param {{orderId?, deliveryData?, replay?, refundedAmount?:number}} [options] */
async function sendOrderStatus(user, serviceName, status, { orderId, deliveryData, replay, refundedAmount = 0 } = {}) {
  const result = status === 'Terminé' ? (formatDelivery(deliveryData) || formatDelivery(replay)) : null;
  const texts = statusTexts(status, { service: serviceName, name: nameOf(user), refunded: refundedAmount, delivered: Boolean(result) });
  if (!texts) return false;
  const url = orderLink(orderId);
  const finish = (t, boxTitle, ctaLabel) => ({
    ...t, subject: `${t.subject} — ${siteName()}`, text: `${t.title} — ${serviceName} — ${url}`,
    box: result && resultBlock(boxTitle, result), cta: { url, label: ctaLabel },
  });
  return sendToUser(user, { icon: texts.icon, iconBg: texts.iconBg }, {
    fr: finish(texts.fr, 'Résultat de votre commande', 'Voir ma commande'),
    en: finish(texts.en, 'Your order result', 'View my order'),
  });
}

// ─── Solde ───────────────────────────────────────────────────────────────────
function sendRecharge(user, amount) {
  const name = nameOf(user);
  const site = siteName();
  const credited = `+${fmtNum(amount)} FG`;
  return sendToUser(user, { icon: ICON.plus, iconBg: '#16a34a' }, {
    fr: {
      subject: `Solde rechargé — ${site}`, text: `${credited} crédités sur votre solde ${site}.`,
      label: 'Recharge confirmée', title: `Votre solde a été crédité, ${name}.`,
      subtitle: 'Votre paiement a bien été confirmé. Vous pouvez dès maintenant passer des commandes.',
      rows: [['Montant crédité', credited], ['Date', fmtDate()]],
      cta: { url: link('/services'), label: 'Passer une commande' },
    },
    en: {
      subject: `Balance credited — ${site}`, text: `${credited} credited to your ${site} balance.`,
      label: 'Balance credited', title: `Your balance has been credited, ${name}.`,
      subtitle: 'Your payment has been confirmed. You can now place orders on our platform.',
      rows: [['Amount credited', credited], ['Date', fmtDate()]],
      cta: { url: link('/services'), label: 'Place an order' },
    },
  });
}

function sendAdminRecharge(user, amount, newBalance) {
  const name = nameOf(user);
  const site = siteName();
  const credited = `+${fmtNum(amount)} FG`;
  const balance = `${fmtNum(newBalance)} FG`;
  return sendToUser(user, { icon: ICON.plus, iconBg: '#16a34a' }, {
    fr: {
      subject: `Solde mis à jour — ${site}`, text: `${credited}. Nouveau solde : ${balance}.`,
      label: 'Solde mis à jour', title: `Votre solde a été mis à jour, ${name}.`,
      subtitle: `Votre compte ${site} a été crédité par un administrateur.`,
      rows: [['Montant ajouté', credited], ['Nouveau solde', balance], ['Date', fmtDate()]],
      cta: { url: link('/services'), label: 'Passer une commande' },
    },
    en: {
      subject: `Balance updated — ${site}`, text: `${credited}. New balance: ${balance}.`,
      label: 'Balance updated', title: `Your balance has been updated, ${name}.`,
      subtitle: `Your ${site} account has been credited by an administrator.`,
      rows: [['Amount added', credited], ['New balance', balance], ['Date', fmtDate()]],
      cta: { url: link('/services'), label: 'Place an order' },
    },
  });
}

// ─── Support ─────────────────────────────────────────────────────────────────
function sendTicketReply(user, { ticketId, subject, message }) {
  const name = nameOf(user);
  const site = siteName();
  const url = link(`/client/tickets/${ticketId}`);
  return sendToUser(user, { icon: ICON.message }, {
    fr: {
      subject: `Réponse à votre demande — ${site}`, text: `${message}\n\nRépondre : ${url}`,
      label: 'Support', title: `Nous vous avons répondu, ${name}.`, subtitle: `À propos de : ${subject}`,
      box: resultBlock('Notre réponse', multiline(message)), cta: { url, label: 'Voir la conversation' },
    },
    en: {
      subject: `Reply to your request — ${site}`, text: `${message}\n\nReply: ${url}`,
      label: 'Support', title: `We have replied, ${name}.`, subtitle: `About: ${subject}`,
      box: resultBlock('Our reply', multiline(message)), cta: { url, label: 'View the conversation' },
    },
  });
}

// ─── E-mails à l'administrateur : fond sombre, pour ne pas les confondre ─────
const adminRow = ([label, value]) => h`
          <tr>
            <td style="padding:10px 12px;font-size:12px;color:#94a3b8;border-bottom:1px solid #334155;white-space:nowrap;">${label}</td>
            <td style="padding:10px 12px;font-size:13px;font-weight:600;color:#f1f5f9;border-bottom:1px solid #334155;">${value}</td>
          </tr>`;

function adminLayout({ accent, ink, heading, top, rows, bottom, cta }) {
  const site = siteName();
  return h`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0f172a;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px;">
    <table width="540" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;">
      <tr><td style="background:${accent};border-radius:12px 12px 0 0;padding:14px 28px;">
        <span style="color:${ink};font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;">${heading} — ${site}</span>
      </td></tr>
      <tr><td style="background:#1e293b;border-radius:0 0 12px 12px;padding:28px 32px;">
        ${top}
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows.map(adminRow)}</table>
        ${bottom}
        <div style="text-align:center;margin:28px 0 8px;">
          <a href="${cta.url}" style="display:inline-block;background:${accent};color:${ink};text-decoration:none;font-size:13px;font-weight:800;padding:11px 28px;border-radius:8px;letter-spacing:.5px;">${cta.label} →</a>
        </div>
      </td></tr>
      <tr><td style="padding:14px 0;text-align:center;"><p style="margin:0;font-size:11px;color:#475569;">Alerte automatique ${site} · Ne pas répondre</p></td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

async function sendAdminNewOrder({ clientName, clientEmail, serviceName, amount, quantity, orderId, date }) {
  const to = process.env.ADMIN_EMAIL;
  if (!to) return false;
  const ref = `#${String(orderId).slice(-8).toUpperCase()}`;
  const service = `${serviceName}${quantity > 1 ? ` × ${quantity}` : ''}`;
  return send({
    to,
    subject: `🛒 Nouvelle commande — ${clientName} — ${fmtNum(amount)} FG`,
    text: `Nouvelle commande : ${clientName} (${clientEmail}) — ${service} — ${fmtNum(amount)} FG — Réf ${ref}`,
    html: adminLayout({
      accent: '#f59e0b', ink: '#0f172a', heading: '🛒 Nouvelle commande',
      top: h`
        <div style="text-align:center;margin-bottom:28px;padding:20px 0;border-bottom:1px solid #334155;">
          <p style="margin:0 0 4px;font-size:11px;color:#94a3b8;letter-spacing:1px;text-transform:uppercase;">Montant débité</p>
          <p style="margin:0;font-size:40px;font-weight:800;color:#f59e0b;line-height:1.1;">${fmtNum(amount)}&nbsp;<span style="font-size:18px;font-weight:600;color:#64748b;">FG</span></p>
        </div>`,
      rows: [['Client', clientName], ['Email', clientEmail], ['Service', service], ['Référence', ref], ['Date', fmtDate(date)]],
      cta: { url: link('/admin/orders'), label: 'Voir dans le dashboard' },
    }),
  });
}

async function sendContactMessage({ name, email, subject, message }) {
  const to = process.env.ADMIN_EMAIL;
  if (!to) {
    console.warn('[CONTACT] ADMIN_EMAIL non défini : message non envoyé.');
    return false;
  }
  return send({
    to,
    subject: `✉️ [Contact] ${name} — ${subject}`,
    text: `De : ${name} (${email})\nSujet : ${subject}\n\n${message}`,
    html: adminLayout({
      accent: '#1a56db', ink: '#ffffff', heading: '✉️ Message de contact',
      rows: [['De', name], ['Email', email], ['Sujet', subject]],
      bottom: h`
        <div style="margin-top:20px;padding:16px;background:#0f172a;border-radius:8px;border:1px solid #334155;">
          <p style="margin:0;font-size:14px;color:#cbd5e1;line-height:1.7;">${multiline(message)}</p>
        </div>`,
      cta: { url: `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(`Re: ${subject}`)}`, label: `Répondre à ${name}` },
    }),
  });
}

module.exports = {
  sendWelcome, sendEmailVerification, sendAccountExists, sendEmailOTP, sendPasswordReset,
  sendOrderConfirmation, sendOrderStatus, sendRecharge, sendAdminRecharge, sendTicketReply,
  sendAdminNewOrder, sendContactMessage,
};
