'use strict';
// Mots de passe saisis dans une commande (ex. activation d'un compte logiciel) : chiffrés dans la
// base, masqués partout, lisibles seulement par l'envoi au fournisseur et par la fiche admin d'une
// commande encore en cours.

const { encrypt, decrypt } = require('./encryption');

const PREFIX = 'secret:';
const MASK = '••••••••';
const SECRET_NAME = /password|passwd|passcode|motdepasse|mdp|pwd|secret|^pass$/i;

const isSecretName = (name) => SECRET_NAME.test(String(name).normalize('NFD').replace(/[̀-ͯ\s_-]/g, ''));
const isSealed = (value) => typeof value === 'string' && value.startsWith(PREFIX);

const mapValues = (data, change) => {
  const source = data instanceof Map ? Object.fromEntries(data) : (data || {});
  return Object.fromEntries(Object.entries(source).map(([key, value]) => [key, change(key, value)]));
};

/** Avant l'enregistrement. @param {string[]} [passwordFields] champs déclarés de type « password » */
const sealSecrets = (data, passwordFields = []) => mapValues(data, (key, value) => (
  (passwordFields.includes(key) || isSecretName(key)) && value !== '' && !isSealed(value) ? PREFIX + encrypt(String(value)) : value
));

/** Pour l'envoi au fournisseur et l'admin qui traite la commande. */
const openSecrets = (data) => mapValues(data, (key, value) => {
  if (!isSealed(value)) return value;
  try { return decrypt(value.slice(PREFIX.length)); } catch { return MASK; }
});

/** Pour toute autre lecture. Couvre aussi les anciennes commandes, enregistrées en clair. */
const maskSecrets = (data) => mapValues(data, (key, value) => (isSealed(value) || (value && isSecretName(key)) ? MASK : value));

module.exports = { sealSecrets, openSecrets, maskSecrets, MASK };
