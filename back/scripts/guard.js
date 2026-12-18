'use strict';
// Garde commune aux scripts qui écrivent en base : ils disent où ils vont écrire et attendent un accord explicite.
// Utilisation : await mongoose.connect(confirmedUri());  puis  node scripts/<script>.js --confirmer

const where = (uri) => {
  const [, host = 'serveur inconnu', name = ''] = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/.exec(uri) || [];
  return `la base « ${name || 'test'} » sur ${host}`; // jamais l'identifiant ni le mot de passe
};

function confirmedUri(argv = process.argv, env = process.env) {
  const uri = env.MONGO_URI || env.MONGODB_URI || env.DATABASE_URL;
  if (!uri) throw new Error('MONGO_URI absent du fichier .env');
  if (!argv.includes('--confirmer')) {
    throw new Error(`Ce script modifie ${where(uri)}. Vérifiez que c'est bien la base voulue, puis relancez-le avec --confirmer.`);
  }
  return uri;
}

module.exports = { confirmedUri };
