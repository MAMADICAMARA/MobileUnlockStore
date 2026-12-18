// back/routes/providerFeedbackRoutes.js
// Routes publiques de callback/webhook fournisseur.
// Montées sur /api/provider-feedback (sans authentification — le fournisseur n'a pas de compte ici).
// La vérification de l'authenticité est faite dans l'adaptateur (parseFeedback).

const express = require('express');
const router  = express.Router();
const { handleFeedback } = require('../services/providerEngine');

router.post('/:slug', async (req, res) => {
  const { slug } = req.params;
  if (!slug || !/^[a-z0-9-]{1,64}$/.test(slug)) return res.status(404).json({ success: false });

  try {
    const result = await handleFeedback(slug, {
      body: req.body,
      headers: req.headers,
      rawBody: req.rawBody || null,
      ip: req.ip,
    });
    return res.status(result.httpStatus).json({ success: result.accepted });
  } catch (err) {
    console.error(`[feedback] erreur slug=${slug}:`, err.message);
    return res.status(500).json({ success: false }); // panne chez nous : le fournisseur renverra sa réponse
  }
});

module.exports = router;
