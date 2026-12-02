'use strict';
// Helper partagé : MongoMemoryServer standalone (pas de replica set nécessaire,
// le code utilise findOneAndUpdate compare-and-swap au lieu de sessions).

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod = null;

async function connect() {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri);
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
