const express = require('express');
const router  = express.Router();
const Faq     = require('../models/Faq');
const { protect, admin } = require('../middleware/authMiddleware');

// GET /api/faq — public
router.get('/', async (req, res) => {
  try {
    const faqs = await Faq.find({ isActive: true }).sort({ order: 1, createdAt: 1 });
    res.json({ success: true, data: faqs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

const validateFaq = (question, answer) => {
  if (!question || typeof question !== 'string' || question.trim().length < 5 || question.length > 500)
    return 'La question doit contenir entre 5 et 500 caractères.';
  if (!answer || typeof answer !== 'string' || answer.trim().length < 5 || answer.length > 5000)
    return 'La réponse doit contenir entre 5 et 5000 caractères.';
  return null;
};

// POST /api/faq — admin
router.post('/', protect, admin, async (req, res) => {
  try {
    const { question, answer, category, order } = req.body;
    const err = validateFaq(question, answer);
    if (err) return res.status(400).json({ success: false, message: err });
    const faq = await Faq.create({ question, answer, category, order });
    res.status(201).json({ success: true, data: faq });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// PUT /api/faq/:id — admin
router.put('/:id', protect, admin, async (req, res) => {
  try {
    const { question, answer, category, order, isActive } = req.body;
    if (question !== undefined || answer !== undefined) {
      const e = validateFaq(question ?? '', answer ?? '');
      if (e) return res.status(400).json({ success: false, message: e });
    }
    const faq = await Faq.findByIdAndUpdate(
      req.params.id,
      { question, answer, category, order, isActive },
      { new: true, runValidators: true }
    );
    if (!faq) return res.status(404).json({ success: false, message: 'FAQ introuvable.' });
    res.json({ success: true, data: faq });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// DELETE /api/faq/:id — admin
router.delete('/:id', protect, admin, async (req, res) => {
  try {
    const faq = await Faq.findByIdAndDelete(req.params.id);
    if (!faq) return res.status(404).json({ success: false, message: 'FAQ introuvable.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

module.exports = router;
