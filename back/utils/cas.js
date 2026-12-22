'use strict';
// Filtre d'écriture conditionnelle : « seulement si le document n'a pas changé depuis sa lecture ».
//
// Piège évité : Mongoose RETIRE d'un filtre toute clé dont la valeur est undefined. { _id, updatedAt: undefined }
// deviendrait { _id } et l'écriture ne serait plus conditionnelle, sans aucune erreur. Ici, undefined → null
// (null est conservé : il correspond à un champ absent ou nul, donc à l'état réellement lu).
// Toute écriture conditionnelle sur un document lu passe par ce module (garde-fou : tests/finance/guards.test.js).

/**
 * @param {Object} doc document lu (lean ou Mongoose)
 * @param {string[]} [fields] champs qui ne doivent pas avoir changé depuis la lecture (updatedAt par défaut)
 * @returns {Object} filtre { _id, champ: valeur lue ou null, … }
 */
function unchangedSince(doc, fields = ['updatedAt']) {
  if (!doc || doc._id === undefined || doc._id === null) throw new Error('Écriture conditionnelle : document sans identifiant.');
  const filter = { _id: doc._id };
  for (const field of fields) filter[field] = doc[field] ?? null;
  return filter;
}

module.exports = { unchangedSince };
