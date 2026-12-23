'use strict';
// Historique en écriture unique : un document enregistré ne se modifie ni ne se supprime plus, par aucun chemin de
// Mongoose. Sont refusés les requêtes du modèle (Model.updateOne, Model.deleteMany…), un nouvel enregistrement d'un
// document déjà en base (doc.save) et bulkWrite : ces deux derniers chemins échappent aux crochets de requête.
// doc.updateOne et doc.deleteOne passent aujourd'hui par les crochets de requête ; leurs crochets de document
// maintiennent le refus si une version de Mongoose change ce détail. Seule l'insertion reste permise (create,
// insertMany). Une écriture directe sur la collection (Model.collection) reste hors de portée de Mongoose.
// Chaque chemin est vérifié par tests/regression/historique.test.js.

const QUERY_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'];

/**
 * @param {import('mongoose').Schema} schema schéma à verrouiller (avant mongoose.model)
 * @param {string} message erreur levée à toute tentative de modification ou de suppression
 */
function writeOnce(schema, message) {
  const refuse = () => { throw new Error(message); };
  schema.pre(QUERY_OPS, refuse);
  schema.pre(['updateOne', 'deleteOne'], { document: true, query: false }, refuse);
  schema.pre('save', function refuseResave() { if (!this.isNew) refuse(); });
  schema.pre('bulkWrite', refuse);
}

module.exports = { writeOnce };
