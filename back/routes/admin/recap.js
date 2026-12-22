'use strict';
// Page Récapitulatif : indicateurs, charges, retraits LengoPay.
// Monté dans routes/adminRoutes.js : protect + admin sur chaque route (401 / 403, aucune donnée financière sinon).

const express = require('express');
const mongoose = require('mongoose');
const Expense = require('../../models/Expense');
const Withdrawal = require('../../models/Withdrawal');
const { resolvePeriod } = require('../../services/finance/period');
const { buildRecap } = require('../../services/finance/recap');
const {
  createExpense, updateExpense, deactivateExpense, createWithdrawal, voidWithdrawal,
  listTemplates, createTemplate, updateTemplate, deactivateTemplate,
} = require('../../services/finance/expenses');
const { logAdmin } = require('../../utils/activityLogger');

const router = express.Router();
const refuse = (res, err) => res.status(err.httpStatus || 400).json({ success: false, code: err.code || 'INVALID_INPUT', message: err.message });
const known = (err) => ['PeriodError', 'ExpenseRefused'].includes(err.name);
const validId = (id) => typeof id === 'string' && mongoose.isValidObjectId(id);

/** Exécute une action ; renvoie les refus attendus en 4xx, laisse remonter le reste au gestionnaire global. */
const handle = (action) => async (req, res) => {
  try {
    return await action(req, res);
  } catch (err) {
    if (known(err)) return refuse(res, err);
    throw err;
  }
};

router.get('/recap', handle(async (req, res) => {
  const pick = (key) => (typeof req.query[key] === 'string' ? req.query[key] : undefined);
  const period = resolvePeriod({ preset: pick('preset'), from: pick('from'), to: pick('to'), granularity: pick('granularity') });
  res.json({ success: true, data: await buildRecap(period) });
}));

router.get('/expenses', async (req, res) => {
  const list = await Expense.find().sort({ startDate: -1 }).limit(500).populate('history.by', 'name').lean();
  res.json({ success: true, data: list });
});

router.post('/expenses', handle(async (req, res) => {
  const expense = await createExpense(req.body || {}, req.user._id);
  await logAdmin(req, 'EXPENSE_CREATED', { expenseId: expense._id, label: expense.label, amountGnf: expense.amountGnf });
  res.status(201).json({ success: true, data: expense });
}));

router.put('/expenses/:id', handle(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, code: 'INVALID_INPUT', message: 'Charge invalide.' });
  const { reason, effectiveFrom, ...changes } = req.body || {};
  const result = await updateExpense(req.params.id, { changes, reason, effectiveFrom }, req.user._id);
  await logAdmin(req, 'EXPENSE_UPDATED', { expenseId: req.params.id, newVersion: result.replaced ? result.expense._id : null, reason });
  res.json({ success: true, data: result });
}));

router.post('/expenses/:id/deactivate', handle(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, code: 'INVALID_INPUT', message: 'Charge invalide.' });
  const expense = await deactivateExpense(req.params.id, req.body || {}, req.user._id);
  await logAdmin(req, 'EXPENSE_DEACTIVATED', { expenseId: req.params.id, reason: req.body && req.body.reason });
  res.json({ success: true, data: expense });
}));

// Modèles de charges : saisis par l'admin, aucun n'est fourni par le code (ADR-002).
router.get('/expense-templates', async (req, res) => {
  res.json({ success: true, data: await listTemplates({ all: req.query.all === '1' }) });
});

router.post('/expense-templates', handle(async (req, res) => {
  const template = await createTemplate(req.body || {}, req.user._id);
  await logAdmin(req, 'EXPENSE_TEMPLATE_CREATED', { templateId: template._id, label: template.label });
  res.status(201).json({ success: true, data: template });
}));

router.put('/expense-templates/:id', handle(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, code: 'INVALID_INPUT', message: 'Modèle invalide.' });
  const template = await updateTemplate(req.params.id, req.body || {}, req.user._id);
  await logAdmin(req, 'EXPENSE_TEMPLATE_UPDATED', { templateId: req.params.id, label: template.label });
  res.json({ success: true, data: template });
}));

router.post('/expense-templates/:id/deactivate', handle(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, code: 'INVALID_INPUT', message: 'Modèle invalide.' });
  const template = await deactivateTemplate(req.params.id, req.user._id);
  await logAdmin(req, 'EXPENSE_TEMPLATE_DEACTIVATED', { templateId: req.params.id, label: template.label });
  res.json({ success: true, data: template });
}));

router.get('/withdrawals', async (req, res) => {
  res.json({ success: true, data: await Withdrawal.find().sort({ date: -1 }).limit(500).lean() });
});

router.post('/withdrawals', handle(async (req, res) => {
  const withdrawal = await createWithdrawal(req.body || {}, req.user._id);
  await logAdmin(req, 'WITHDRAWAL_CREATED', { withdrawalId: withdrawal._id, amountGnf: withdrawal.amountGnf, feeGnf: withdrawal.feeGnf });
  res.status(201).json({ success: true, data: withdrawal });
}));

router.post('/withdrawals/:id/void', handle(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, code: 'INVALID_INPUT', message: 'Retrait invalide.' });
  const withdrawal = await voidWithdrawal(req.params.id, req.body || {}, req.user._id);
  await logAdmin(req, 'WITHDRAWAL_VOIDED', { withdrawalId: req.params.id, reason: withdrawal.voidReason });
  res.json({ success: true, data: withdrawal });
}));

module.exports = router;
