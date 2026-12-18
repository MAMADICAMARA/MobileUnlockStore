'use strict';
const express = require('express');
const Faq = require('../models/Faq');
const { protect, admin } = require('../middleware/authMiddleware');
const { BadRequest, text, requireIds } = require('../utils/input');

const router = express.Router();
requireIds(router, 'id');

const notFound = () => new BadRequest('FAQ introuvable.', { status: 404 });

/** Champs présents dans la demande, vérifiés un par un. */
function readFaq(body) {
  const fields = {};
  if (body.question !== undefined) fields.question = text(body.question, 'La question', { min: 5, max: 500 });
  if (body.answer !== undefined) fields.answer = text(body.answer, 'La réponse', { min: 5, max: 5000 });
  if (body.category !== undefined) fields.category = text(body.category, 'La catégorie', { max: 100 }) || 'général';
  if (body.order !== undefined) {
    if (body.order === null || typeof body.order === 'object' || !Number.isFinite(Number(body.order))) throw new BadRequest('Ordre : nombre attendu.');
    fields.order = Number(body.order);
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new BadRequest('État : vrai ou faux attendu.');
    fields.isActive = body.isActive;
  }
  return fields;
}

router.get('/', async (req, res) => {
  res.json({ success: true, data: await Faq.find({ isActive: true }).sort({ order: 1, createdAt: 1 }) });
});

router.post('/', protect, admin, async (req, res) => {
  const fields = readFaq({ ...req.body, question: req.body.question ?? '', answer: req.body.answer ?? '' });
  res.status(201).json({ success: true, data: await Faq.create(fields) });
});

router.put('/:id', protect, admin, async (req, res) => {
  const faq = await Faq.findByIdAndUpdate(req.params.id, { $set: readFaq(req.body) }, { returnDocument: 'after', runValidators: true });
  if (!faq) throw notFound();
  res.json({ success: true, data: faq });
});

router.delete('/:id', protect, admin, async (req, res) => {
  if (!await Faq.findByIdAndDelete(req.params.id)) throw notFound();
  res.json({ success: true });
});

module.exports = router;
