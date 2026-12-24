'use strict';
// Annonces : visibles des seuls clients connectés, programmées, une à la fois, jusqu'à leur fermeture.
// Une annonce fermée ne revient que si son contenu change. L'administration seule les gère.

const { api, M, account } = require('../helpers/shop')();

const HOUR = 3_600_000;
const at = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const valid = (extra = {}) => ({
  title: { fr: 'Promo de Noël', en: 'Christmas sale' },
  body: { fr: 'Remise sur les licences.\nJusqu\'au 31.', en: 'Discount on licences.' },
  style: 'promo',
  startsAt: at(-1),
  endsAt: at(24),
  priority: 0,
  isActive: true,
  ...extra,
});

const create = (admin, body = valid()) => api('POST', '/api/admin/announcements', { as: admin, body });
const current = (who) => api('GET', '/api/announcements/current', { as: who });
const dismiss = (who, a, revision = a.revision) => api('POST', `/api/announcements/${a.id || a._id}/dismiss`, { as: who, body: { revision } });

describe('accès', () => {
  test('seul un admin gère les annonces ; un visiteur ne lit rien', async () => {
    const [client, employee] = [await account('client'), await account('utilisateur-employer')];
    for (const who of [client, employee]) {
      expect((await api('GET', '/api/admin/announcements', { as: who })).status).toBe(403);
      expect((await create(who)).status).toBe(403);
    }
    expect((await api('GET', '/api/announcements/current')).status).toBe(401);
    expect(await M('Announcement').countDocuments()).toBe(0);
  });

  test('un admin ou un employé ne voit jamais le modal ; un client le voit', async () => {
    const admin = await account('admin');
    expect((await create(admin)).status).toBe(201);
    expect((await current(admin)).body.data).toBeNull();
    expect((await current(await account('utilisateur-employer'))).body.data).toBeNull();
    const seen = (await current(await account('client'))).body.data;
    expect(seen).toMatchObject({ title: { fr: 'Promo de Noël', en: 'Christmas sale' }, style: 'promo', revision: 1, button: null });
    expect(seen).not.toHaveProperty('createdBy');
  });
});

describe('saisie stricte', () => {
  test.each([
    ['titre français manquant', { title: { fr: '', en: 'x' } }],
    ['message français manquant', { body: { en: 'x' } }],
    ['titre trop long', { title: { fr: 'x'.repeat(121) } }],
    ['style inconnu', { style: 'rouge' }],
    ['fin avant début', { startsAt: at(5), endsAt: at(1) }],
    ['date illisible', { startsAt: 'demain' }],
    ['priorité décimale', { priority: 1.5 }],
    ['priorité négative', { priority: -1 }],
    ['image hors Cloudinary', { imageUrl: 'https://exemple.com/a.png' }],
    ['lien javascript:', { button: { label: { fr: 'Voir' }, url: 'javascript:alert(1)' } }],
    ['lien //autre-site', { button: { label: { fr: 'Voir' }, url: '//evil.example' } }],
    ['lien http', { button: { label: { fr: 'Voir' }, url: 'http://exemple.com' } }],
    ['lien avec identifiants', { button: { label: { fr: 'Voir' }, url: 'https://a:b@exemple.com' } }],
    ['lien sans texte', { button: { label: { fr: '' }, url: '/services' } }],
    ['texte sans lien', { button: { label: { fr: 'Voir' }, url: '' } }],
    ['champ inconnu', { revision: 9 }],
    ['activation non booléenne', { isActive: 'oui' }],
    ['titre qui n\'est pas un objet', { title: 'Promo' }],
    ['texte du bouton qui n\'est pas un objet', { button: { label: 'Voir', url: '/services' } }],
    ['titre français qui n\'est pas un texte', { title: { fr: { $ne: '' } } }],
    ['langue inconnue dans le titre', { title: { fr: 'Promo', de: 'Aktion' } }],
    ['bouton qui n\'est pas un objet', { button: 'Voir' }],
    ['fin illisible', { endsAt: 'jamais' }],
    ['lien avec antislash', { button: { label: { fr: 'Voir' }, url: '/\\evil.example' } }],
  ])('%s : refusée, rien enregistré', async (label, change) => {
    const r = await create(await account('admin'), valid(change));
    expect(r.status).toBe(400);
    expect(typeof r.body.message).toBe('string');
    expect(await M('Announcement').countDocuments()).toBe(0);
  });

  test('bouton vers une page du site ou une adresse https : accepté', async () => {
    const admin = await account('admin');
    for (const url of ['/services?type=imei', 'https://wa.me/224000000']) {
      expect((await create(admin, valid({ button: { label: { fr: 'Voir', en: 'See' }, url } }))).status).toBe(201);
    }
  });

  test.each([
    ['texte du bouton qui n\'est pas un objet', { button: { label: 'Voir', url: '/services' } }],
    ['titre français qui n\'est pas un texte', { title: { fr: { $ne: '' } } }],
    ['langue inconnue dans le titre', { title: { fr: 'Promo', de: 'Aktion' } }],
    ['priorité textuelle', { priority: 'haute' }],
    ['fin avant début', { endsAt: at(-5) }],
    ['champ inconnu', { createdBy: '0123456789abcdef01234567' }],
  ])('modification %s : refusée, annonce inchangée', async (label, change) => {
    const admin = await account('admin');
    const created = (await create(admin)).body.data;
    const r = await api('PATCH', `/api/admin/announcements/${created._id}`, { as: admin, body: change });
    expect(r.status).toBe(400);
    expect(typeof r.body.message).toBe('string');
    const stored = await M('Announcement').findById(created._id).lean();
    expect([stored.revision, stored.updatedAt.toISOString()]).toEqual([1, created.updatedAt]);
  });
});

describe('programmation et ordre', () => {
  test('ni brouillon, ni avant le début, ni après la fin', async () => {
    const admin = await account('admin');
    await create(admin, valid({ isActive: false }));
    await create(admin, valid({ startsAt: at(2), endsAt: at(5) }));
    await create(admin, valid({ startsAt: at(-5), endsAt: at(-1) }));
    expect((await current(await account('client'))).body.data).toBeNull();
    const states = (await api('GET', '/api/admin/announcements', { as: admin })).body.data.map((a) => a.state).sort();
    expect(states).toEqual(['draft', 'ended', 'scheduled']);
  });

  test('la plus prioritaire d\'abord ; une fois fermée, la suivante ; puis plus rien', async () => {
    const admin = await account('admin');
    await create(admin, valid({ title: { fr: 'Basse' }, priority: 1 }));
    await create(admin, valid({ title: { fr: 'Haute' }, priority: 10, endsAt: null }));
    const client = await account('client');
    const first = (await current(client)).body.data;
    expect(first.title.fr).toBe('Haute');
    expect((await current(client)).body.data.title.fr).toBe('Haute'); // reparaît tant qu'elle n'est pas fermée
    expect((await dismiss(client, first)).status).toBe(200);
    const second = (await current(client)).body.data;
    expect(second.title.fr).toBe('Basse');
    await dismiss(client, second);
    expect((await current(client)).body.data).toBeNull();
    expect((await current(await account('client'))).body.data.title.fr).toBe('Haute'); // propre à chaque client
  });

  test('plus de 50 annonces en cours, toutes fermées sauf la dernière : celle-ci est montrée', async () => {
    const admin = await account('admin');
    const client = await account('client');
    const saved = await M('Announcement').insertMany(Array.from({ length: 51 }, (_, i) => ({
      ...valid({ endsAt: null, priority: 100 - i }), title: { fr: `Annonce ${i}`, en: '' }, createdBy: admin.user._id,
    })));
    await M('AnnouncementDismissal').insertMany(saved.slice(0, 50).map((a) => ({ announcementId: a._id, userId: client.user._id, revision: 1 })));
    expect((await current(client)).body.data.title.fr).toBe('Annonce 50');
  });
});

describe('fermeture', () => {
  test('modifier le contenu la remontre ; changer la programmation ne la remontre pas', async () => {
    const admin = await account('admin');
    const created = (await create(admin)).body.data;
    const client = await account('client');
    await dismiss(client, (await current(client)).body.data);

    const moved = await api('PATCH', `/api/admin/announcements/${created._id}`, { as: admin, body: { priority: 5, endsAt: at(48) } });
    expect([moved.status, moved.body.meta.contentChanged, moved.body.data.revision]).toEqual([200, false, 1]);
    expect((await current(client)).body.data).toBeNull();

    const edited = await api('PATCH', `/api/admin/announcements/${created._id}`, { as: admin, body: { body: { fr: 'Nouveau texte' } } });
    expect([edited.status, edited.body.meta.contentChanged, edited.body.data.revision]).toEqual([200, true, 2]);
    const again = (await current(client)).body.data;
    expect([again.revision, again.body.fr]).toEqual([2, 'Nouveau texte']);

    const list = (await api('GET', '/api/admin/announcements', { as: admin })).body.data;
    expect(list[0].dismissedCount).toBe(0); // la fermeture comptait pour l'ancienne version
    await dismiss(client, again);
    expect((await api('GET', '/api/admin/announcements', { as: admin })).body.data[0].dismissedCount).toBe(1);
  });

  test('fermeture rejouée sans effet ; version inventée, annonce inconnue ou non-client : refus', async () => {
    const admin = await account('admin');
    const created = (await create(admin)).body.data;
    const client = await account('client');
    expect((await dismiss(client, created, 1)).status).toBe(200);
    expect((await dismiss(client, created, 1)).status).toBe(200);
    expect(await M('AnnouncementDismissal').countDocuments()).toBe(1);
    for (const revision of [2, 0, 1.5, '1', null]) expect((await dismiss(client, created, revision)).status).toBe(400);
    expect((await dismiss(client, { id: '0123456789abcdef01234567', revision: 1 })).status).toBe(404);
    expect((await dismiss(client, { id: 'pas-un-id', revision: 1 })).status).toBe(400);
    expect((await dismiss(admin, created)).status).toBe(403);
  });

  test('deux fermetures simultanées : la version la plus récente est gardée', async () => {
    const admin = await account('admin');
    const created = (await create(admin)).body.data;
    await api('PATCH', `/api/admin/announcements/${created._id}`, { as: admin, body: { body: { fr: 'Version 2' } } });
    const client = await account('client');
    const Dismissal = M('AnnouncementDismissal');
    // L'autre appareil vient d'enregistrer la version 1 : l'insertion de celui-ci entre en collision (clé unique).
    await Dismissal.create({ announcementId: created._id, userId: client.user._id, revision: 1 });
    const spy = jest.spyOn(Dismissal, 'updateOne').mockRejectedValueOnce(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));
    try {
      expect((await dismiss(client, { id: created._id }, 2)).status).toBe(200);
    } finally {
      spy.mockRestore();
    }
    expect((await Dismissal.findOne({ announcementId: created._id }).lean()).revision).toBe(2);
  });

  test('supprimer une annonce efface ses fermetures et la journalise', async () => {
    const admin = await account('admin');
    const created = (await create(admin)).body.data;
    const client = await account('client');
    await dismiss(client, created);
    expect((await api('DELETE', `/api/admin/announcements/${created._id}`, { as: admin })).status).toBe(200);
    expect(await M('Announcement').countDocuments()).toBe(0);
    expect(await M('AnnouncementDismissal').countDocuments()).toBe(0);
    const actions = (await M('ActivityLog').find({ category: 'admin' }).lean()).map((l) => l.action).sort();
    expect(actions).toEqual(['ANNOUNCEMENT_CREATE', 'ANNOUNCEMENT_DELETE']);
    expect((await api('DELETE', `/api/admin/announcements/${created._id}`, { as: admin })).status).toBe(404);
  });
});
