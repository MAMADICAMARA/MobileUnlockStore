'use strict';
const ActivityLog = require('../models/ActivityLog');

const logActivity = async ({ userId, userEmail, userName = '', action, category, details = {}, req, status = 'success' }) => {
  try {
    const ip = (req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim()
      || req?.connection?.remoteAddress
      || req?.ip
      || '';
    const userAgent = req?.headers?.['user-agent'] || '';
    await ActivityLog.create({ userId, userEmail, userName, action, category, details, ip, userAgent, status });
  } catch (err) {
    console.error('[ACTIVITY] Log error:', err.message);
  }
};

module.exports = { logActivity };
