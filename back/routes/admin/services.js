'use strict';
// Services manuels du site.

const express = require('express');
const Service = require('../../models/Service');
const ProviderService = require('../../models/ProviderService');
const { receiveImage, storeImage } = require('../../utils/imageUpload');
const { BadRequest, requireIds } = require('../../utils/input');

const router = express.Router();
requireIds(router, 'id');

// Tout ce que le formulaire peut modifier. Un champ ajouté au formulaire doit être ajouté ici,
// sinon il est perdu : tests/admin/services.test.js compare cette liste au modèle.
const WRITABLE = Object.freeze([
  'name', 'description', 'price', 'category', 'deliveryTime', 'imageUrl', 'instructions', 'active',
  'fieldsRequired', 'metadata', 'minQuantity', 'maxQuantity', 'licenseDuration', 'translations',
]);

const notFound = () => new BadRequest('Service non trouvé', { status: 404 });

function readService(body) {
  const given = Object.fromEntries(WRITABLE.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
  if (given.minQuantity !== undefined) given.minQuantity = Number(given.minQuantity) || 1;
  if (given.maxQuantity !== undefined) given.maxQuantity = Number(given.maxQuantity) || 0; // 0 = pas de limite
  return given;
}

async function save(service) {
  if (service.maxQuantity > 0 && service.maxQuantity < service.minQuantity) {
    throw new BadRequest('La quantité maximale doit être supérieure ou égale à la quantité minimale.');
  }
  try {
    return await service.save();
  } catch (err) {
    if (err.code === 11000) throw new BadRequest('Un service porte déjà ce nom.', { status: 409 });
    throw err;
  }
}

router.get('/services', async (req, res) => {
  res.json(await Service.find({}).lean());
});

router.get('/services/:id', async (req, res) => {
  const service = await Service.findById(req.params.id);
  if (!service) throw notFound();
  res.json(service);
});

router.post('/services', async (req, res) => {
  const given = readService(req.body);
  const limits = given.category === 'Credit' ? { minQuantity: 10, maxQuantity: 100 } : {};
  res.status(201).json(await save(new Service({ ...limits, ...given })));
});

router.put('/services/:id', async (req, res) => {
  const service = await Service.findById(req.params.id);
  if (!service) throw notFound();
  service.set(readService(req.body));
  res.json(await save(service));
});

router.patch('/services/:id/toggle', async (req, res) => {
  if (typeof req.body.active !== 'boolean') throw new BadRequest('Le champ « active » doit valoir true ou false.');
  const service = await Service.findByIdAndUpdate(req.params.id, { $set: { active: req.body.active } }, { returnDocument: 'after' });
  if (!service) throw notFound();
  res.json(service);
});

router.delete('/services/:id', async (req, res) => {
  const service = await Service.findByIdAndDelete(req.params.id);
  if (!service) throw notFound();
  await ProviderService.deleteMany({ serviceId: service._id }); // une association sans service ne sert plus à rien
  res.json({ success: true, message: 'Service supprimé' });
});

// Désactive en masse les services sans fournisseur associé.
router.post('/services/deactivate-unlinked', async (req, res) => {
  const linked = await ProviderService.distinct('serviceId', { isActive: true });
  const { modifiedCount } = await Service.updateMany({ _id: { $nin: linked }, active: true }, { $set: { active: false } });
  res.json({ success: true, deactivated: modifiedCount, message: `${modifiedCount} service(s) désactivé(s).` });
});

router.post('/services/upload-image', receiveImage, async (req, res) => {
  if (!req.file) throw new BadRequest('Aucune image fournie.');
  if (!process.env.CLOUDINARY_CLOUD_NAME) throw new BadRequest('L\'envoi d\'images n\'est pas configuré sur le serveur.', { status: 409 });
  let url;
  try {
    url = await storeImage(req.file.buffer, { folder: 'services' });
  } catch (err) {
    console.error('[CLOUDINARY] Image de service refusée :', err.message);
    throw new BadRequest('L\'image n\'a pas pu être enregistrée. Réessayez avec une autre image.', { status: err.http_code === 400 ? 400 : 409 });
  }
  res.json({ success: true, url });
});

module.exports = router;
module.exports.WRITABLE = WRITABLE;
