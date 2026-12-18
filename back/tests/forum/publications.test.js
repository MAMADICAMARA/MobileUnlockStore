'use strict';
const express = require('express');
const request = require('supertest');
const jwt     = require('jsonwebtoken');

// Cloudinary est simulé : les tests n'envoient aucune image.
jest.mock('cloudinary', () => ({ v2: { config: jest.fn(), uploader: { upload_stream: jest.fn() } } }));
const { uploader } = require('cloudinary').v2;

const db             = require('../helpers/db');
const User           = require('../../models/User');
const ForumCategory  = require('../../models/ForumCategory');
const ForumThread    = require('../../models/ForumThread');
const ForumReaction  = require('../../models/ForumReaction');
const SystemSettings = require('../../models/SystemSettings');
const Service        = require('../../models/Service');
const ProviderCatalogItem = require('../../models/ProviderCatalogItem');

const { catchAsyncErrors, errorHandler } = require('../../middleware/errors');

catchAsyncErrors();
const app = express();
app.use(express.json());
app.use('/api/forum', require('../../routes/forumRoutes'));
app.use(errorHandler);

const IMAGE_URL = 'https://res.cloudinary.com/demo/forum.webp';
let category, author, reader, other, base;

const account = async (name) => {
  const u = await User.create({ name, email: `${name}@test.local`, password: 'Secret123' });
  return { id: String(u._id), auth: `Bearer ${jwt.sign({ id: u._id, _id: u._id, role: 'client' }, process.env.JWT_SECRET)}` };
};
const publish = (who, data) => request(app).post('/api/forum/threads').set('Authorization', who.auth).send({ ...base, ...data });
const withFile = (who, data, buffer, options) => {
  const r = request(app).post('/api/forum/threads').set('Authorization', who.auth);
  Object.entries({ ...base, ...data }).forEach(([k, v]) => r.field(k, v));
  return r.attach('image', buffer, options);
};
const PNG = { filename: 'a.png', contentType: 'image/png' };
const put = (who, id, what, body) => request(app).put(`/api/forum/threads/${id}/${what}`).set('Authorization', who.auth).send(body);
const feed = (who) => {
  const r = request(app).get(`/api/forum/categories/${category.slug}/threads`);
  return who ? r.set('Authorization', who.auth) : r;
};

beforeAll(async () => { await db.connect(); await ForumReaction.init(); });
afterAll(() => db.disconnect());
beforeEach(async () => {
  await db.clearAll();
  uploader.upload_stream.mockReset().mockImplementation((o, cb) => ({ end: () => cb(null, { secure_url: IMAGE_URL }) }));
  const settings = await SystemSettings.getSettings();
  settings.forumEnabled = true;
  await settings.save();
  category = await ForumCategory.create({ name: 'iPhone', slug: 'iphone' });
  [author, reader, other] = [await account('auteur'), await account('lecteur'), await account('autre')];
  base = { title: 'Mon iPhone est bloqué', body: 'Voici le détail du problème.', categoryId: String(category._id), type: 'question' };
});

describe('Publier', () => {
  test('question sans image : acceptée, aucun envoi', async () => {
    const r = await publish(author, {});
    expect(r.status).toBe(201);
    expect(r.body.data.imageUrl).toBe('');
    expect(uploader.upload_stream).not.toHaveBeenCalled();
  });

  test('question avec image : visible dans le fil', async () => {
    expect((await withFile(author, {}, Buffer.from('img'), PNG)).status).toBe(201);
    const [t] = (await feed()).body.data.threads;
    expect(t).toMatchObject({ imageUrl: IMAGE_URL, title: base.title, body: base.body });
  });

  test('imageUrl envoyée par le client : ignorée', async () => {
    expect((await publish(author, { imageUrl: 'https://pirate.test/x.png' })).body.data.imageUrl).toBe('');
  });

  test('image refusée : mauvais format, trop grande, ou sur un autre type', async () => {
    expect((await withFile(author, {}, Buffer.from('<svg/>'), { filename: 'a.svg', contentType: 'image/svg+xml' })).status).toBe(400);
    expect((await withFile(author, {}, Buffer.alloc(5 * 1024 * 1024 + 1), PNG)).status).toBe(413);
    expect((await withFile(author, { type: 'discussion' }, Buffer.from('img'), PNG)).status).toBe(400);
    expect(await ForumThread.countDocuments()).toBe(0);
  });

  test('texte invalide : aucune image envoyée ; panne Cloudinary : rien publié', async () => {
    expect((await withFile(author, { title: 'abc' }, Buffer.from('img'), PNG)).status).toBe(400);
    expect(uploader.upload_stream).not.toHaveBeenCalled();

    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    uploader.upload_stream.mockImplementation((o, cb) => ({ end: () => cb(new Error('KO')) }));
    expect((await withFile(author, {}, Buffer.from('img'), PNG)).status).toBe(502);
    spy.mockRestore();
    expect(await ForumThread.countDocuments()).toBe(0);
  });

  test('tutoriel : lien YouTube obligatoire et vérifié', async () => {
    const ok = await publish(author, { type: 'tutorial', videoUrl: 'https://youtu.be/dQw4w9WgXcQ?si=x' });
    expect(ok.body.data.youtubeId).toBe('dQw4w9WgXcQ');
    for (const videoUrl of [undefined, '', 'https://youtube.com.pirate.test/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)']) {
      expect((await publish(author, { type: 'tutorial', videoUrl })).status).toBe(400);
    }
  });

  test('visiteur refusé ; 11e publication en 15 min refusée', async () => {
    expect((await request(app).post('/api/forum/threads').send(base)).status).toBe(401);
    for (let i = 0; i < 10; i += 1) expect((await publish(author, {})).status).toBe(201);
    expect((await publish(author, {})).status).toBe(429);
    expect((await publish(reader, {})).status).toBe(201); // limite par compte
  });
});

describe('Onglet « Tout »', () => {
  const all = (query = '') => request(app).get(`/api/forum/threads${query}`);

  test('mélange les catégories actives, sans sujet supprimé ni catégorie masquée', async () => {
    const samsung = await ForumCategory.create({ name: 'Samsung', slug: 'samsung' });
    const hidden  = await ForumCategory.create({ name: 'Masquée', slug: 'masquee' });
    await publish(author, { title: 'Sujet iPhone' });
    await publish(author, { title: 'Sujet Samsung', categoryId: String(samsung._id) });
    await publish(author, { title: 'Sujet masqué', categoryId: String(hidden._id) });
    const gone = await publish(author, { title: 'Sujet supprimé' });
    await ForumCategory.updateOne({ _id: hidden._id }, { isActive: false });
    await ForumThread.updateOne({ _id: gone.body.data._id }, { isDeleted: true });

    const { threads, pagination } = (await all()).body.data;
    expect(threads.map(t => [t.title, t.category.slug])).toEqual([['Sujet Samsung', 'samsung'], ['Sujet iPhone', 'iphone']]);
    expect(pagination.total).toBe(2);
    expect(Object.keys(threads[0].author).sort()).toEqual(['name']); // ni l'email, ni l'identifiant du compte
  });

  test('pages sans trou ni doublon, épinglé en tête ; forum masqué : refusé', async () => {
    const ids = [];
    for (let i = 0; i < 5; i += 1) ids.push((await publish(author, { title: `Sujet numéro ${i}` })).body.data._id);
    await ForumThread.updateMany({}, { lastReplyAt: new Date() }); // même date : l'ordre doit rester stable
    await ForumThread.updateOne({ _id: ids[0] }, { isPinned: true });
    const seen = [];
    for (const p of [1, 2, 3]) seen.push(...(await all(`?page=${p}&limit=2`)).body.data.threads.map(t => t._id));
    expect(seen[0]).toBe(ids[0]);
    expect([...seen].sort()).toEqual([...ids].sort());
    expect((await all('?limit=-5&page=-1')).status).toBe(200);

    await SystemSettings.updateOne({}, { forumEnabled: false });
    expect((await all()).status).toBe(403);
  });
});

describe('Service à commander', () => {
  let item, service;
  const setProduct = (who, id, productId) => put(who, id, 'product', { productId });
  const first = async () => (await feed()).body.data.threads[0];

  beforeEach(async () => {
    item = await ProviderCatalogItem.create({
      providerId: category._id, externalId: '1', name: '053LLM Credit', price: 7, currency: 'USD', sellingPrice: 150000,
      isPublished: true, translations: { fr: { name: 'Crédit 053LLM', info: 'x' } },
    });
    service = await Service.create({ name: 'UnlockTool', description: 'd', price: 250000, category: 'Server' });
  });

  test('publié avec un service : prix de vente affiché, coût fournisseur jamais envoyé', async () => {
    expect((await publish(author, { productId: String(item._id) })).status).toBe(201);
    const t = await first();
    expect(t.product).toEqual({
      _id: String(item._id), name: '053LLM Credit', price: 150000, imageUrl: null,
      translations: { fr: { name: 'Crédit 053LLM' }, en: { name: '' } },
    });
    expect(t).not.toHaveProperty('productId');
    const one = await request(app).get(`/api/forum/threads/${t._id}`);
    expect(one.body.data.thread.product.price).toBe(150000);
  });

  test('le prix suit la boutique ; un service retiré de la vente disparaît', async () => {
    await publish(author, { productId: String(item._id) });
    await ProviderCatalogItem.updateOne({ _id: item._id }, { sellingPrice: 160000 });
    expect((await first()).product.price).toBe(160000);
    await ProviderCatalogItem.updateOne({ _id: item._id }, { isPublished: false });
    expect((await first()).product).toBeNull();
  });

  test('service inconnu, non publié, désactivé ou mal formé : refusé', async () => {
    await ProviderCatalogItem.updateOne({ _id: item._id }, { isPublished: false });
    await Service.updateOne({ _id: service._id }, { active: false });
    for (const productId of [String(item._id), String(service._id), String(category._id), 'abc', { $ne: null }]) {
      expect((await publish(author, { productId })).status).toBe(400);
    }
    expect(await ForumThread.countDocuments()).toBe(0);
  });

  test('ajout et retrait : auteur et admin seulement, sans remonter la publication', async () => {
    const { _id: id, lastReplyAt } = (await publish(author, {})).body.data;
    const boss = await account('patron');
    await User.updateOne({ _id: boss.id }, { role: 'admin' });

    expect((await setProduct(reader, id, String(service._id))).status).toBe(403);
    expect((await request(app).put(`/api/forum/threads/${id}/product`).send({ productId: null })).status).toBe(401);
    expect((await setProduct(author, id, undefined)).status).toBe(400);
    expect((await setProduct(author, id, String(service._id))).body.data.product.price).toBe(250000);
    expect((await setProduct(boss, id, String(item._id))).body.data.product.price).toBe(150000);
    expect((await first()).lastReplyAt).toBe(lastReplyAt);
    expect((await setProduct(author, id, null)).body.data.product).toBeNull();
    expect((await first()).product).toBeNull();
  });
});

describe('J\'aime et notes', () => {
  let id;
  beforeEach(async () => { id = (await publish(author, {})).body.data._id; });

  test('like : un seul par personne, même en rafale, et annulable', async () => {
    await Promise.all(Array.from({ length: 5 }, () => put(reader, id, 'like', { liked: true })));
    expect((await put(other, id, 'like', { liked: true })).body.data).toEqual({ likeCount: 2, myLike: true });
    await Promise.all(Array.from({ length: 3 }, () => put(reader, id, 'like', { liked: false })));
    expect((await ForumThread.findById(id)).likeCount).toBe(1);
  });

  test('note : moyenne juste, modifiable, une seule par personne même en rafale', async () => {
    await Promise.all([5, 3, 4, 2].map(stars => put(reader, id, 'rating', { stars })));
    expect((await ForumThread.findById(id)).ratingCount).toBe(1);
    await put(reader, id, 'rating', { stars: 5 });
    const r = await put(other, id, 'rating', { stars: 2 });
    expect(r.body.data).toEqual({ ratingCount: 2, ratingSum: 7, myRating: 2 });
  });

  test('refus : note hors limites, sa propre publication, visiteur, sujet supprimé', async () => {
    for (const stars of [0, 6, 2.5, '5', null, { $gt: 0 }]) expect((await put(reader, id, 'rating', { stars })).status).toBe(400);
    expect((await put(author, id, 'rating', { stars: 5 })).status).toBe(403);
    expect((await request(app).put(`/api/forum/threads/${id}/like`).send({ liked: true })).status).toBe(401);
    await ForumThread.updateOne({ _id: id }, { isDeleted: true });
    expect((await put(reader, id, 'like', { liked: true })).status).toBe(404);
    expect(await ForumReaction.countDocuments()).toBe(0);
  });

  test('chacun voit ses propres réactions ; visiteur ou jeton invalide : aucune', async () => {
    await put(reader, id, 'like', { liked: true });
    await put(reader, id, 'rating', { stars: 4 });
    expect((await feed(reader)).body.data.threads[0]).toMatchObject({ myLike: true, myRating: 4, likeCount: 1 });
    expect((await feed(other)).body.data.threads[0]).toMatchObject({ myLike: false, myRating: 0, likeCount: 1 });
    expect((await feed({ auth: 'Bearer faux' })).body.data.threads[0]).toMatchObject({ myLike: false, myRating: 0 });
    const one = await request(app).get(`/api/forum/threads/${id}`).set('Authorization', reader.auth);
    expect(one.body.data.thread).toMatchObject({ myLike: true, myRating: 4 });
  });
});
