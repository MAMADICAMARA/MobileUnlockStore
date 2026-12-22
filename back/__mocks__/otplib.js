'use strict';
// Pris automatiquement par Jest, qui ne sait pas charger le vrai otplib (modules ES).
// Le seul code juste est 123456. Comme le vrai otplib, une vérification réussie renvoie le pas de temps
// du code (timeStep) ; ici chaque vérification correspond à un nouveau pas, comme si la personne attendait
// le code suivant de son application. Pour rejouer un même pas, un test remplace verify (jest.spyOn).
let step = 1_000_000;

module.exports = {
  generateSecret: () => 'SECRETDETEST',
  generateURI: () => 'otpauth://totp/test',
  verify: async ({ token }) => {
    if (token !== '123456') return { valid: false };
    step += 1;
    return { valid: true, delta: 0, timeStep: step, epoch: step * 30 };
  },
};
