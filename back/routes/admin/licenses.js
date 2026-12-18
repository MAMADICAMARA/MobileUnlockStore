'use strict';
// Licences délivrées (créées à la livraison d'une commande, services/licenses.js).

const express = require('express');
const License = require('../../models/License');
const { pageOf } = require('../../utils/input');

const router = express.Router();

router.get('/licenses', async (req, res) => {
  const { skip, limit, describe } = pageOf(req.query, { limit: 100, max: 200 });
  const [licenses, total] = await Promise.all([
    License.find({}).populate('user', 'name email').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    License.countDocuments({}),
  ]);
  res.json({ success: true, data: licenses, pagination: describe(total) });
});

module.exports = router;
