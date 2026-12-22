'use strict';
// Politique de sécurité des comptes : connexion ET confirmation d'une action sensible par code (paramètres
// financiers, taux). Un seul réglage pour tout le site : les deux chemins partagent le même compteur
// d'échecs (User.failedLoginAttempts) et le même blocage (User.lockUntil).

const MINUTE = 60 * 1000;

module.exports = Object.freeze({
  TOTP_TOLERANCE_S: 30,          // décalage d'horloge accepté entre le serveur et le téléphone
  MAX_FAILED_ATTEMPTS: 5,        // mots de passe ou codes faux avant blocage
  LOCK_DURATION_MS: 15 * MINUTE, // durée du blocage
});
