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
  limits:  { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, TYPES.includes(file.mimetype)),
}).single('image');

// Middleware : place l'image dans req.file, ou répond avec un message clair si l'envoi est refusé.
const receiveThumbnail = (req, res, next) =>
  upload(req, res, (err) => {
    if (!err) return next();
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({
      success: false,
      message: tooBig ? 'Image trop grande (5 Mo maximum).' : 'Envoi de l\'image invalide.',
    });
  });

// Le type annoncé par le navigateur ne prouve rien : allowed_formats fait vérifier le contenu réel par Cloudinary.
// L'image est réduite et convertie en WebP avant d'être stockée, pour que la page publique reste légère.
const storeThumbnail = (buffer) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          folder: 'mobileunlockstore/tutorials',
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
          transformation: [{ width: 1200, height: 1200, crop: 'limit' }],
          format: 'webp',
        },
        (err, result) => (err ? reject(err) : resolve(result.secure_url))
      )
      .end(buffer);
  });

module.exports = { receiveThumbnail, storeThumbnail };
