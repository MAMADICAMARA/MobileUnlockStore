// Pointe mongodb-memory-server vers le binaire mongod 9.0 déjà installé.
// Sans ces variables le package télécharge un binaire de 628 Mo.
process.env.MONGOMS_SYSTEM_BINARY = 'C:\\Program Files\\MongoDB\\Server\\9.0\\bin\\mongod.exe';
process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
process.env.MONGOMS_PREFER_GLOBAL_PATH = '1';

// Variables minimales pour que les modules se chargent
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '12345678901234567890123456789012';
process.env.JWT_SECRET     = process.env.JWT_SECRET     || 'test-jwt-secret';
process.env.NODE_ENV       = 'test';
