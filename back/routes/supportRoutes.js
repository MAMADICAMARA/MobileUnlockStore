// back/routes/supportRoutes.js
const express = require('express');
const router = express.Router();
const { createTicket, getMyTickets } = require('../controllers/supportController');
const { protect } = require('../middleware/authMiddleware');

// @route   POST /api/support/contact — PUBLIC, envoi email admin
router.post('/contact', async (req, res) => {
  try {
    const { name, subject, message } = req.body;
    const email = (req.body.email || '').trim().toLowerCase();

    if (!name || typeof name !== 'string' || name.trim().length < 2 || name.length > 100)
      return res.status(400).json({ success: false, message: 'Nom invalide (2–100 caractères).' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res.status(400).json({ success: false, message: 'Adresse email invalide.' });
    if (!subject || typeof subject !== 'string' || subject.trim().length < 3 || subject.length > 200)
      return res.status(400).json({ success: false, message: 'Sujet invalide (3–200 caractères).' });
    if (!message || typeof message !== 'string' || message.trim().length < 10 || message.length > 2000)
      return res.status(400).json({ success: false, message: 'Message invalide (10–2000 caractères).' });

    const { sendContactMessage } = require('../utils/sendEmail');
    await sendContactMessage({ name: name.trim(), email, subject: subject.trim(), message: message.trim() });

    res.json({ success: true, message: 'Votre message a bien été envoyé.' });
  } catch (err) {
    console.error('[CONTACT]', err.message);
    res.status(500).json({ success: false, message: 'Erreur lors de l\'envoi du message.' });
  }
});

// @route   POST /api/support/tickets
// @desc    Créer un ticket
router.post('/tickets', protect, createTicket);

// @route   GET /api/support/tickets
// @desc    Lister les tickets de l'utilisateur
router.get('/tickets', protect, getMyTickets);

module.exports = router;
