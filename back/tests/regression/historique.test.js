'use strict';
// Historiques en écriture unique (utils/writeOnce.js) : paramètres financiers, seuils de sécurité, taux et journal
// des prix. Aucun chemin de Mongoose ne modifie ni ne supprime un document enregistré ; seule l'insertion passe.

const mongoose = require('mongoose');
const db = require('../helpers/db');
const { TEST_SETTINGS } = require('../helpers/finance');
const { TEST_SECURITY } = require('../helpers/security');

const M = (name) => require(`../../models/${name}`);
const someone = () => new mongoose.Types.ObjectId();
const at = (object, path) => path.split('.').reduce((value, key) => value[key], object);

/** [modèle, document valide, changement tenté] */
const HISTORIES = [
  ['FinanceSettings', () => ({ version: 1, values: { ...TEST_SETTINGS }, reason: 'Essai', createdBy: someone() }), { 'values.markupBps': 1 }],
  ['SecuritySettings', () => ({ version: 1, values: { ...TEST_SECURITY }, origin: 'environment', reason: 'Essai' }), { 'values.maxFailedAttempts': 100 }],
  ['ExchangeRate', () => ({ currency: 'USD', rateGnf: 10_000, note: 'Essai' }), { rateGnf: 1 }],
  ['PriceChange', () => ({ catalogItemId: someone(), origin: 'admin', outcome: 'repriced' }), { outcome: 'blocked' }],
];

beforeAll(() => db.connect());
afterAll(() => db.disconnect());
beforeEach(() => db.clearAll());

describe.each(HISTORIES)('%s : écriture unique', (name, valid, change) => {
  const [[path, value]] = Object.entries(change);

  test('insertion permise, puis aucune modification ni suppression, quel que soit le chemin', async () => {
    const Model = M(name);
    const doc = await Model.create(valid());
    const loaded = () => Model.findById(doc._id);
    const attempts = {
      'Model.updateOne': () => Model.updateOne({ _id: doc._id }, { $set: change }),
      'Model.updateMany': () => Model.updateMany({}, { $set: change }),
      'Model.findOneAndUpdate': () => Model.findOneAndUpdate({ _id: doc._id }, { $set: change }),
      'Model.findByIdAndUpdate': () => Model.findByIdAndUpdate(doc._id, { $set: change }),
      'Model.replaceOne': () => Model.replaceOne({ _id: doc._id }, valid()),
      'Model.findOneAndReplace': () => Model.findOneAndReplace({ _id: doc._id }, valid()),
      'Model.deleteOne': () => Model.deleteOne({ _id: doc._id }),
      'Model.deleteMany': () => Model.deleteMany({}),
      'Model.findOneAndDelete': () => Model.findOneAndDelete({ _id: doc._id }),
      'Model.findByIdAndDelete': () => Model.findByIdAndDelete(doc._id),
      'Model.bulkWrite': () => Model.bulkWrite([{ updateOne: { filter: { _id: doc._id }, update: { $set: change } } }]),
      'doc.save (document chargé puis modifié)': async () => { const d = await loaded(); d.set(path, value); return d.save(); },
      'doc.updateOne': async () => (await loaded()).updateOne({ $set: change }),
      'doc.deleteOne': async () => (await loaded()).deleteOne(),
    };

    const outcomes = [];
    for (const [label, attempt] of Object.entries(attempts)) {
      try {
        await attempt();
        outcomes.push(`${label} : accepté`);
      } catch (err) {
        if (!/ne se modifie pas/.test(err.message)) outcomes.push(`${label} : refusé pour une autre raison (${err.message})`);
      }
    }
    expect(outcomes).toEqual([]);

    const stored = await Model.collection.findOne({ _id: doc._id });
    expect(stored).not.toBeNull();
    expect(at(stored, path)).toEqual(at(doc.toObject(), path));
  });
});
