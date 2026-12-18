'use strict';
// Helper partagé : MongoMemoryServer standalone (pas de replica set nécessaire,
// le code utilise findOneAndUpdate compare-and-swap au lieu de sessions).

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod = null;

async function connect() {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  // Le pilote MongoDB 7.9 charge « os » par import() dynamique, que Jest ne sait pas faire : on le lui fournit.
  await mongoose.connect(uri, { runtimeAdapters: { os: require('os') } });
  return uri;
}

async function clearAll() {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}

async function disconnect() {
  await mongoose.disconnect();
  if (mongod) { await mongod.stop(); mongod = null; }
}

module.exports = { connect, clearAll, disconnect };
