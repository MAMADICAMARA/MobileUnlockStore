'use strict';
const express = require('express');
const request = require('supertest');
const jwt     = require('jsonwebtoken');

const db       = require('../helpers/db');
const User     = require('../../models/User');
const Tutorial = require('../../models/Tutorial');
const SystemSettings = require('../../models/SystemSettings');
const { extractYoutubeId } = require('../../utils/youtube');
const { catchAsyncErrors, errorHandler } = require('../../middleware/errors');

// Cloudinary est simulé : les tests n'envoient aucune image.
jest.mock('cloudinary', () => ({ v2: { config: jest.fn(), uploader: { upload_stream: jest.fn() } } }));
const { uploader } = require('cloudinary').v2;

const ID = 'dQw4w9WgXcQ';

// app.js entier n'est pas chargeable sous Jest (otplib est publié en ESM) : on monte les routeurs utiles seuls.
catchAsyncErrors();
const app = express();
app.use(express.json());
app.use('/api/tutorials', require('../../routes/tutorialRoutes'));
app.use('/api/admin/tutorials', require('../../routes/tutorialAdminRoutes'));
app.use('/api/system', require('../../routes/systemRoutes'));
app.use(errorHandler);

describe('extractYoutubeId', () => {
  test.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?list=PL123&v=${ID}&t=30s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/embed/${ID}`,
    `https://studio.youtube.com/video/${ID}/edit`,
    `  youtube.com/watch?v=${ID}  `,
  ])('accepte %s', (link) => {
    expect(extractYoutubeId(link)).toBe(ID);
  });

  test.each([
    '', '   ', null, undefined, 42, { $ne: null }, ['https://youtu.be/dQw4w9WgXcQ'],
    'hello-world',
    `javascript:alert(1)//youtube.com/watch?v=${ID}`,
    `javascript://youtube.com/watch?v=${ID}`,
    `data:text/html,https://youtu.be/${ID}`,
    `https://youtube.com.evil.com/watch?v=${ID}`,
    `https://youtube.com@evil.com/watch?v=${ID}`,
    `https://evil.com/youtu.be/${ID}`,
    `https://evil.com/?u=https://youtu.be/${ID}`,
    'https://www.youtube.com/playlist?list=PL1234567890',
    'https://www.youtube.com/@gsmfacile',
    'https://youtu.be/tropcourt',
    `https://www.youtube.com/watch?v=${ID}"><script>`,
    'https://www.youtube.com/watch?v=bad id here',
    `https://youtu.be/${'a'.repeat(3000)}`,
  ])('refuse %p', (link) => {
    expect(extractYoutubeId(link)).toBeNull();
  });
});

describe('API tutoriels', () => {
  let adminToken, clientToken;
  const as = (token) => ({ Authorization: `Bearer ${token}` });
  const valid = {
    title: 'Comment recharger par carte', category: 'Paiements', topic: 'Carte',
    description: 'Pas à pas.', youtubeUrl: `https://youtu.be/${ID}`,
  };

  beforeAll(async () => {
    await db.connect();
    await Tutorial.init();
  });
  afterAll(db.disconnect);

  beforeEach(async () => {
    await db.clearAll();
    await SystemSettings.create({ key: 'global', tutorialsEnabled: true });
    const make = async (role) => {
      const user = await User.create({ name: role, email: `${role}@test.local`, password: 'MotDePasse#2026', role });
      return jwt.sign({ id: user._id }, process.env.JWT_SECRET);
    };
    adminToken  = await make('admin');
    clientToken = await make('client');
  });

  test('la liste publique ne montre que les tutoriels publiés, triés, sans champ interne', async () => {
    await Tutorial.create([
      { title: 'B', category: 'c', youtubeId: ID, order: 2, isPublished: true },
      { title: 'Brouillon', category: 'c', youtubeId: ID, order: 0 },
      { title: 'A', category: 'c', youtubeId: ID, order: 1, isPublished: true },
    ]);
    const res = await request(app).get('/api/tutorials');
    expect(res.status).toBe(200);
    expect(res.body.data.map((t) => t.title)).toEqual(['A', 'B']);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(['_id', 'category', 'description', 'thumbnailUrl', 'title', 'topic', 'youtubeId']);
  });

  test('rubrique masquée tant que l\'admin ne l\'affiche pas : API publique fermée, gestion ouverte', async () => {
    await SystemSettings.deleteMany({});
    const status = async () => (await request(app).get('/api/system/status')).body;
    const put = (token, enabled) => request(app).put('/api/system/tutorials').set(as(token)).send({ enabled });

    expect(await status()).toMatchObject({ tutorialsEnabled: false });
    const closed = await request(app).get('/api/tutorials');
    expect([closed.status, closed.body.code]).toEqual([403, 'TUTORIALS_DISABLED']);
    expect((await request(app).get('/api/admin/tutorials').set(as(adminToken))).status).toBe(200);

    expect((await put(clientToken, true)).status).toBe(403);
    expect((await put(adminToken, 'oui')).status).toBe(400);
    expect((await put(adminToken, true)).body).toMatchObject({ success: true, tutorialsEnabled: true });
    expect(await status()).toMatchObject({ tutorialsEnabled: true, forumEnabled: false }); // un interrupteur ne touche pas l'autre
    expect((await request(app).get('/api/tutorials')).status).toBe(200);

    await put(adminToken, false);
    expect((await request(app).get('/api/tutorials')).status).toBe(403);
  });

  test.each([['get', ''], ['post', ''], ['patch', '/64b000000000000000000001'], ['delete', '/64b000000000000000000001']])(
    '%s /api/admin/tutorials%s : 401 sans token, 403 pour un client',
    async (method, path) => {
      const url = `/api/admin/tutorials${path}`;
      expect((await request(app)[method](url).send(valid)).status).toBe(401);
      expect((await request(app)[method](url).set(as(clientToken)).send(valid)).status).toBe(403);
      expect(await Tutorial.countDocuments()).toBe(0);
    }
  );

  test('cycle complet : brouillon, publication, modification, suppression', async () => {
    const created = await request(app).post('/api/admin/tutorials').set(as(adminToken)).send(valid);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ youtubeId: ID, isPublished: false });
    expect(JSON.stringify(created.body.data)).not.toContain('youtu.be');

    const url = `/api/admin/tutorials/${created.body.data._id}`;
    expect((await request(app).get('/api/tutorials')).body.data).toHaveLength(0);

    await request(app).patch(url).set(as(adminToken)).send({ isPublished: true }).expect(200);
    expect((await request(app).get('/api/tutorials')).body.data).toHaveLength(1);

    const edited = await request(app).patch(url).set(as(adminToken))
      .send({ title: 'Nouveau titre', youtubeUrl: 'https://youtu.be/aaaaaaaaaaa' });
    expect(edited.body.data).toMatchObject({ title: 'Nouveau titre', youtubeId: 'aaaaaaaaaaa', isPublished: true, category: 'Paiements' });

    await request(app).delete(url).set(as(adminToken)).expect(200);
    await request(app).delete(url).set(as(adminToken)).expect(404);
    expect((await request(app).get('/api/tutorials')).body.data).toHaveLength(0);
  });

  test.each([
    ['sans lien',             { youtubeUrl: undefined }],
    ['lien d\'un autre site', { youtubeUrl: 'https://evil.com/watch?v=dQw4w9WgXcQ' }],
    ['lien vide',             { youtubeUrl: '' }],
    ['sans titre',            { title: '   ' }],
    ['sans catégorie',        { category: undefined }],
    ['titre trop long',       { title: 'x'.repeat(151) }],
    ['titre objet',           { title: { $gt: '' } }],
    ['ordre négatif',         { order: -1 }],
    ['ordre non numérique',   { order: 'abc' }],
  ])('refuse la création : %s', async (_label, override) => {
    const res = await request(app).post('/api/admin/tutorials').set(as(adminToken)).send({ ...valid, ...override });
    expect(res.status).toBe(400);
    expect(res.body.message).toBeTruthy();
    expect(res.body.message).not.toMatch(/Cast to|Path `/);
    expect(await Tutorial.countDocuments()).toBe(0);
  });

  test('youtubeId envoyé directement est ignoré : seul le lien analysé compte', async () => {
    const res = await request(app).post('/api/admin/tutorials').set(as(adminToken))
      .send({ ...valid, youtubeUrl: undefined, youtubeId: ID });
    expect(res.status).toBe(400);
  });

  test('ID malformé : 400, pas 500', async () => {
    await request(app).patch('/api/admin/tutorials/abc').set(as(adminToken)).send({ title: 'x' }).expect(400);
    await request(app).delete('/api/admin/tutorials/abc').set(as(adminToken)).expect(400);
  });

  test('une modification invalide ne change rien en base', async () => {
    const t = await Tutorial.create({ title: 'Stable', category: 'c', youtubeId: ID });
    await request(app).patch(`/api/admin/tutorials/${t._id}`).set(as(adminToken)).send({ title: '', isPublished: true }).expect(400);
    expect(await Tutorial.findById(t._id).lean()).toMatchObject({ title: 'Stable', isPublished: false });
  });

  describe('miniature', () => {
    const IMAGE = 'https://res.cloudinary.com/demo/image/upload/v1/mobileunlockstore/tutorials/abc.webp';
    const cloudinaryAnswers = (err, result) =>
      uploader.upload_stream.mockImplementation((options, done) => ({ end: () => done(err, result) }));
    const sendImage = (token, { content = Buffer.from('image'), contentType = 'image/png' } = {}) =>
      request(app).post('/api/admin/tutorials/thumbnail').set(token ? as(token) : {})
        .attach('image', content, { filename: 'miniature', contentType });

    beforeEach(() => {
      process.env.CLOUDINARY_CLOUD_NAME = 'demo';
      uploader.upload_stream.mockReset();
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      delete process.env.CLOUDINARY_CLOUD_NAME;
      jest.restoreAllMocks();
    });

    test('envoi réservé à l\'admin', async () => {
      expect((await sendImage(null)).status).toBe(401);
      expect((await sendImage(clientToken)).status).toBe(403);
      expect(uploader.upload_stream).not.toHaveBeenCalled();
    });

    test('envoie l\'image dans le dossier des tutoriels et renvoie son adresse', async () => {
      cloudinaryAnswers(null, { secure_url: IMAGE });
      const res = await sendImage(adminToken);
      expect(res.status).toBe(200);
      expect(res.body.url).toBe(IMAGE);
      expect(uploader.upload_stream.mock.calls[0][0]).toMatchObject({
        folder: 'mobileunlockstore/tutorials', allowed_formats: ['jpg', 'png', 'webp'],
      });
    });

    test.each(['image/svg+xml', 'image/gif', 'text/html', 'application/pdf'])('refuse un fichier %s', async (contentType) => {
      const res = await sendImage(adminToken, { contentType });
      expect(res.status).toBe(400);
      expect(uploader.upload_stream).not.toHaveBeenCalled();
    });

    test('refuse plus de 5 Mo', async () => {
      const res = await sendImage(adminToken, { content: Buffer.alloc(5 * 1024 * 1024 + 1) });
      expect(res.status).toBe(413);
      expect(uploader.upload_stream).not.toHaveBeenCalled();
    });

    test('sans fichier : 400 ; Cloudinary non configuré : 503', async () => {
      await request(app).post('/api/admin/tutorials/thumbnail').set(as(adminToken)).expect(400);
      delete process.env.CLOUDINARY_CLOUD_NAME;
      expect((await sendImage(adminToken)).status).toBe(503);
    });

    test('faux fichier image : 400 ; panne de Cloudinary : 502 sans détail interne', async () => {
      cloudinaryAnswers({ message: 'Invalid image file', http_code: 400 });
      expect((await sendImage(adminToken)).status).toBe(400);
      cloudinaryAnswers({ message: 'Invalid api_key 123456', http_code: 401 });
      const res = await sendImage(adminToken);
      expect(res.status).toBe(502);
      expect(JSON.stringify(res.body)).not.toMatch(/api_key|123456/);
    });

    test('enregistrée, visible côté public, puis retirée', async () => {
      const created = await request(app).post('/api/admin/tutorials').set(as(adminToken))
        .send({ ...valid, thumbnailUrl: IMAGE, isPublished: true }).expect(201);
      const publicList = async () => (await request(app).get('/api/tutorials')).body.data;
      expect((await publicList())[0].thumbnailUrl).toBe(IMAGE);

      await request(app).patch(`/api/admin/tutorials/${created.body.data._id}`).set(as(adminToken)).send({ thumbnailUrl: '' }).expect(200);
      expect((await publicList())[0].thumbnailUrl).toBe('');
    });

    test.each([
      'https://evil.com/image.png',
      'http://res.cloudinary.com/demo/image/upload/v1/a.webp',
      'https://res.cloudinary.com.evil.com/demo/image/upload/v1/a.webp',
      'https://res.cloudinary.com@evil.com/demo/image/upload/v1/a.webp',
      'javascript:alert(1)//res.cloudinary.com/demo/image/upload/v1/a.webp',
      'https://res.cloudinary.com/demo/image/upload/v1/a.webp" onerror="alert(1)',
      'https://res.cloudinary.com/demo/raw/upload/v1/a.svg',
      { $ne: null },
    ])('adresse d\'image refusée : %p', async (thumbnailUrl) => {
      await request(app).post('/api/admin/tutorials').set(as(adminToken)).send({ ...valid, thumbnailUrl }).expect(400);
      expect(await Tutorial.countDocuments()).toBe(0);
    });
  });
});
