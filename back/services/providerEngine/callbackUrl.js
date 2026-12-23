'use strict';
// Adresse publique du serveur où un fournisseur annonce le résultat d'une commande (variable PROVIDER_CALLBACK_BASE_URL).
// Le fournisseur exige une adresse HTTPS valide ; l'adresse complète est <base>/api/provider-feedback/<slug>.

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string|null} adresse https sans identifiants, requête ni fragment ; null si absente ou invalide
 */
function httpsCallbackBase(env = process.env) {
  const base = String(env.PROVIDER_CALLBACK_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!base) return null;
  let url;
  try { url = new URL(base); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  return base;
}

module.exports = { httpsCallbackBase };
