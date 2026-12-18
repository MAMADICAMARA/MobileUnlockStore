'use strict';
// Comptes : liste, blocage, rôles, recharge du solde.

const express = require('express');
const User = require('../../models/User');
const Order = require('../../models/Order');
const wallet = require('../../services/wallet');
const { formatFG } = require('../../services/orderNotices');
const { notifyUser } = require('../../utils/notifications');
const { sendAdminRecharge } = require('../../utils/sendEmail');
const { logAdmin } = require('../../utils/activityLogger');
const { BadRequest, text, oneOf, pageOf, requireIds, searchPattern } = require('../../utils/input');

const router = express.Router();
requireIds(router, 'id');

const ROLES = Object.freeze(['client', 'admin', 'utilisateur-employer']);
const VISIBLE = 'name email phone country language role employeeCode balance isActive isEmailVerified isMaintenanceAllowed twoFactorEnabled createdAt';

const userNotFound = () => new BadRequest('Utilisateur non trouvé', { status: 404 });
const readEmail = (value) => {
  const email = text(value, 'Email', { min: 1, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequest('Email invalide.');
  return email;
};

// ─── Liste ───────────────────────────────────────────────────────────────────

router.get('/users', async (req, res) => {
  const { skip, limit, describe } = pageOf(req.query);
  const role = oneOf(req.query.role, ROLES);
  const search = searchPattern(req.query.search);
  const filter = { ...(role ? { role } : {}), ...(search ? { $or: [{ name: search }, { email: search }] } : {}) };
  const [users, total] = await Promise.all([
    User.find(filter).select(VISIBLE).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const counts = await Order.aggregate([
    { $match: { userId: { $in: users.map((u) => u._id) } } },
    { $group: { _id: '$userId', n: { $sum: 1 } } },
  ]);
  const ordersOf = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({
    success: true,
    data: users.map((u) => ({ ...u, ordersCount: ordersOf.get(String(u._id)) || 0 })),
    pagination: describe(total),
  });
});

// Vérification rapide avant une recharge
router.get('/check-user', async (req, res) => {
  const user = await User.findOne({ email: readEmail(req.query.email) })
    .select('name email balance role isActive isEmailVerified -_id').lean();
  if (!user) return res.status(404).json({ success: false, exists: false, message: 'Aucun compte trouvé pour cet email.' });
  return res.json({ success: true, exists: true, ...user });
});

// ─── Accès ───────────────────────────────────────────────────────────────────

router.put('/users/:id/toggle-block', async (req, res) => {
  const target = await User.findById(req.params.id).select('email role isActive').lean();
  if (!target) throw userNotFound();
  if (String(target._id) === req.user.id) throw new BadRequest('Vous ne pouvez pas bloquer votre propre compte.');
  if (target.role === 'admin') throw new BadRequest('Impossible de bloquer un compte administrateur.');
  const isActive = target.isActive === false;
  await User.updateOne({ _id: target._id }, { $set: { isActive } });
  await logAdmin(req, isActive ? 'ADMIN_UNBLOCK_USER' : 'ADMIN_BLOCK_USER', { target: target.email });
  res.json({ success: true, isActive, message: isActive ? 'Compte débloqué avec succès.' : 'Compte bloqué avec succès.' });
});

router.put('/users/:id/maintenance-access', async (req, res) => {
  const target = await User.findById(req.params.id).select('email isMaintenanceAllowed').lean();
  if (!target) throw userNotFound();
  const isMaintenanceAllowed = !target.isMaintenanceAllowed;
  await User.updateOne({ _id: target._id }, { $set: { isMaintenanceAllowed } });
  await logAdmin(req, 'ADMIN_MAINTENANCE_ACCESS', { target: target.email, isMaintenanceAllowed });
  res.json({
    success: true,
    isMaintenanceAllowed,
    message: isMaintenanceAllowed ? 'Client autorisé à accéder au site pendant la maintenance.' : 'Accès maintenance retiré pour ce client.',
  });
});

// ─── Rôles et employés ───────────────────────────────────────────────────────

router.post('/change-role', async (req, res) => {
  const email = readEmail(req.body.email);
  const role = oneOf(req.body.role, ROLES);
  if (!role) throw new BadRequest('Rôle invalide');
  const user = await User.findOne({ email }).select('name email role employeeCode').lean();
  if (!user) throw new BadRequest("Cet email n'existe pas", { status: 404 });
  if (String(user._id) === req.user.id) throw new BadRequest('Vous ne pouvez pas changer votre propre rôle.');

  const employeeCode = user.employeeCode
    || (role === 'utilisateur-employer' ? await User.generateEmployeeCode(user.name, user.email) : undefined);
  await User.updateOne({ _id: user._id }, { $set: { role, ...(employeeCode ? { employeeCode } : {}) } });
  await logAdmin(req, 'ADMIN_CHANGE_ROLE', { target: email, from: user.role, to: role });
  res.json({ success: true, message: 'Rôle mis à jour avec succès', user: { name: user.name, email, role, employeeCode } });
});

router.get('/employees', async (req, res) => {
  const employees = await User.find({ role: 'utilisateur-employer' }).select('name email employeeCode createdAt').lean();
  res.json({ success: true, count: employees.length, employees });
});

// ─── Recharge du solde ───────────────────────────────────────────────────────

const rechargeMax = () => Number(process.env.RECHARGE_MAX_GNF) || 10_000_000;

function readAmount(value) {
  const amount = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) throw new BadRequest('Le montant doit être un nombre positif.');
  if (Math.abs(amount - wallet.roundMoney(amount)) > 1e-6) throw new BadRequest('Le montant ne peut pas avoir plus de 2 décimales.');
  if (amount > rechargeMax()) throw new BadRequest(`Le montant dépasse le plafond autorisé (${formatFG(rechargeMax())})`);
  return wallet.roundMoney(amount);
}

// Une clé par formulaire envoyé : un double clic ou un réseau lent ne crédite qu'une fois.
function readKey(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[\w:-]{8,100}$/.test(value)) throw new BadRequest('Clé de recharge invalide.');
  return value;
}

router.post('/recharge-balance', async (req, res) => {
  const email = readEmail(req.body.email);
  const amount = readAmount(req.body.amount);
  const key = readKey(req.body.idempotencyKey);
  const user = await User.findOne({ email }).select('name email language').lean();
  if (!user) throw new BadRequest("Cet email n'existe pas", { status: 404 });

  let result;
  try {
    result = await wallet.move({
      key: key ? `recharge:${req.user.id}:${key}` : wallet.newKey('recharge'),
      userId: user._id, amount, type: 'recharge', adminId: req.user._id,
    });
  } catch (err) {
    if (err.code !== wallet.WALLET_ERROR.KEY_REUSED) throw err;
    throw new BadRequest('Cette recharge a déjà été enregistrée avec un autre montant ou un autre client. Vérifiez le solde du client.', { status: 409, code: 'KEY_REUSED' });
  }
  if (result.duplicate) {
    return res.json({ success: true, duplicate: true, message: 'Cette recharge était déjà enregistrée : elle n\'a pas été créditée une seconde fois.', newBalance: result.balance });
  }

  await logAdmin(req, 'ADMIN_RECHARGE', { target: email, amount, newBalance: result.balance });
  await notifyUser({
    userId: user._id,
    title: '💰 Solde rechargé',
    message: `Votre solde a été rechargé de ${formatFG(amount)}. Nouveau solde : ${formatFG(result.balance)}.`,
    type: 'success',
  });
  sendAdminRecharge(user, amount, result.balance).catch((err) => console.error('[EMAIL] Recharge non annoncée :', err.message));
  return res.json({ success: true, message: 'Balance rechargée avec succès', newBalance: result.balance });
});

module.exports = router;
