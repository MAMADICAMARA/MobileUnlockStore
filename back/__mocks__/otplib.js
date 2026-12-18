'use strict';
// Pris automatiquement par Jest, qui ne sait pas charger le vrai otplib (modules ES).
// Le seul code juste est 123456.
module.exports = {
  generateSecret: () => 'SECRETDETEST',
  generateURI: () => 'otpauth://totp/test',
  verify: async ({ token }) => ({ valid: token === '123456' }),
};
