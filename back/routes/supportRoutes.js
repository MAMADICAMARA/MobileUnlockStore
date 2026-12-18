'use strict';
const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { requireIds } = require('../utils/input');
const support = require('../controllers/supportController');

const router = express.Router();
requireIds(router, 'id');

router.post('/contact', support.contact); // public, limité dans app.js

router.post('/tickets',              protect, support.createTicket);
router.get('/tickets',               protect, support.getMyTickets);
router.get('/tickets/:id',           protect, support.getMyTicket);
router.post('/tickets/:id/messages', protect, support.replyToTicket);

module.exports = router;
