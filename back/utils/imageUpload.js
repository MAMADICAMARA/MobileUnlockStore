'use strict';
// Image envoyée par un formulaire (forum, tutoriels, services) : mêmes contrôles partout.
const multer     = require('multer');
const cloudinary = require('cloudinary').v2;

// Pas de SVG : ce format peut contenir du script.
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 5 * 1024 * 1024, files: 1, fields: 10 },
  // Un format refusé doit donner une erreur, pas un envoi silencieux sans image.
  fileFilter: (req, file, cb) =>
    TYPES.includes(file.mimetype) ? cb(null, true) : cb(Object.assign(new Error('type'), { code: 'BAD_TYPE' })),
}).single('image');

const MESSAGES = {
  LIMIT_FILE_SIZE: 'Image trop grande (5 Mo maximum).',
  BAD_TYPE:        'Format d\'image non accepté (JPG, PNG ou WebP).',
};

// Place l'image éventuelle dans req.file. Une requête JSON sans fichier passe telle quelle.
const receiveImage = (req, res, next) =>
  upload(req, res, (err) => {
    if (!err) return next();
    res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
      success: false,
      message: MESSAGES[err.code] || 'Envoi de l\'image invalide.',
    });
  });

// allowed_formats fait vérifier le contenu réel par Cloudinary (le type annoncé ne prouve rien).
// L'image est réduite et convertie en WebP avant d'être stockée : les pages publiques restent légères.
const storeImage = (buffer, { folder, maxSide = 1600 }) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          folder: `mobileunlockstore/${folder}`,
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
          transformation: [{ width: maxSide, height: maxSide, crop: 'limit' }],
          format: 'webp',
        },
        (err, result) => (err ? reject(err) : resolve(result.secure_url))
      )
      .end(buffer);
  });

module.exports = { receiveImage, storeImage };
