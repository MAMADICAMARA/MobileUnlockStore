'use strict';
// Annonces : laquelle montrer à un client, fermeture, et gestion par l'administration.
// Règles : seuls les clients connectés les voient ; une annonce reparaît à chaque visite tant que le client ne l'a pas
// fermée ; une fois fermée, elle ne revient que si son contenu est modifié (nouvelle « revision »).

const Announcement = require('../models/Announcement');
const AnnouncementDismissal = require('../models/AnnouncementDismissal');
const { BadRequest, isObject } = require('../utils/input');

/** Champs du contenu : les modifier remontre l'annonce à ceux qui l'avaient fermée. */
const CONTENT_FIELDS = Object.freeze(['title', 'body', 'imageUrl', 'button', 'style']);
const SCHEDULE_FIELDS = Object.freeze(['startsAt', 'endsAt', 'priority', 'isActive']);
const FIELDS = Object.freeze([...CONTENT_FIELDS, ...SCHEDULE_FIELDS]);
const CANDIDATES = 50; // annonces en cours lues par série pour un client (borne technique de chaque requête)

const notFound = () => new BadRequest('Annonce introuvable.', { status: 404 });

/** Filtre des annonces visibles à cet instant. */
const liveAt = (now) => ({
  isActive: true,
  startsAt: { $lte: now },
  $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
});

/** Ce que voit le client : le contenu, jamais l'auteur ni les réglages internes. */
const publicView = (a) => ({
  id: String(a._id),
  revision: a.revision,
  title: a.title,
  body: a.body,
  imageUrl: a.imageUrl || '',
  button: a.button && a.button.url ? { label: a.button.label, url: a.button.url } : null,
  style: a.style,
});

/**
 * L'annonce à montrer à ce client : la plus prioritaire (puis la plus récente) qu'il n'a pas fermée dans sa version actuelle.
 * Les annonces en cours sont lues par séries : aucune n'est oubliée, même si le client a fermé toutes celles d'avant.
 * @returns {Promise<Object|null>}
 */
async function currentFor(userId, now = new Date()) {
  for (let skip = 0; ; skip += CANDIDATES) {
    const live = await Announcement.find(liveAt(now)).sort({ priority: -1, startsAt: -1, _id: -1 })
      .skip(skip).limit(CANDIDATES).lean();
    if (!live.length) return null;
    const closed = await AnnouncementDismissal.find({ userId, announcementId: { $in: live.map((a) => a._id) } }).lean();
    const closedRevision = new Map(closed.map((d) => [String(d.announcementId), d.revision]));
    const next = live.find((a) => (closedRevision.get(String(a._id)) || 0) < a.revision);
    if (next) return publicView(next);
    if (live.length < CANDIDATES) return null;
  }
}

/** Le client ferme l'annonce dans la version qu'il a vue. Rejouer la même fermeture ne change rien. */
async function dismiss(userId, announcementId, revision) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new BadRequest('Version de l\'annonce invalide.');
  const announcement = await Announcement.findById(announcementId).select('revision').lean();
  if (!announcement) throw notFound();
  if (revision > announcement.revision) throw new BadRequest('Version de l\'annonce invalide.');
  const record = () => AnnouncementDismissal.updateOne({ announcementId, userId }, { $max: { revision } }, { upsert: true });
  try {
    await record();
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Deux fermetures simultanées (deux appareils) : l'autre a créé la ligne ; on y reporte cette version,
    // pour que la plus récente l'emporte au lieu d'être perdue.
    await record();
  }
}

// ─── Administration ─────────────────────────────────────────────────────────

function readDate(value, label, { optional = false } = {}) {
  if (optional && (value === null || value === '')) return null;
  if (typeof value !== 'string' || !value) throw new BadRequest(`${label} : date attendue.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequest(`${label} : date invalide.`);
  return date;
}

/** Ne retient que les champs connus, dans le type attendu. Un champ inconnu est refusé (rien n'est ignoré en silence). */
function readInput(body) {
  if (!isObject(body)) throw new BadRequest('Annonce attendue.');
  const unknown = Object.keys(body).filter((key) => !FIELDS.includes(key));
  if (unknown.length) throw new BadRequest(`Champ(s) inconnu(s) : ${unknown.join(', ')}.`);
  const out = {};
  for (const key of ['title', 'body']) {
    if (body[key] === undefined) continue;
    if (!isObject(body[key])) throw new BadRequest(`${key === 'title' ? 'Titre' : 'Message'} : texte en français et en anglais attendu.`);
    out[key] = body[key];
  }
  if (body.button !== undefined) {
    if (body.button !== null && !isObject(body.button)) throw new BadRequest('Bouton invalide.');
    out.button = body.button || { label: { fr: '', en: '' }, url: '' };
  }
  if (body.imageUrl !== undefined) out.imageUrl = body.imageUrl === null ? '' : body.imageUrl;
  if (body.style !== undefined) out.style = body.style;
  if (body.startsAt !== undefined) out.startsAt = readDate(body.startsAt, 'Date de début');
  if (body.endsAt !== undefined) out.endsAt = readDate(body.endsAt, 'Date de fin', { optional: true });
  if (body.priority !== undefined) out.priority = body.priority;
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new BadRequest('Activation : vrai ou faux attendu.');
    out.isActive = body.isActive;
  }
  return out;
}

/** Erreur de saisie Mongoose → message clair pour l'admin. */
function refusal(err) {
  if (err.name === 'ValidationError') {
    const first = Object.values(err.errors)[0];
    return new BadRequest(first.name === 'CastError' ? `Valeur invalide pour « ${first.path} ».` : first.message);
  }
  if (err.name === 'StrictModeError') return new BadRequest('Champ inconnu dans l\'annonce.');
  return err;
}

async function create(body, adminId) {
  const input = readInput(body);
  try {
    return (await Announcement.create({ ...input, createdBy: adminId })).toObject();
  } catch (err) {
    throw refusal(err);
  }
}

async function update(id, body, adminId) {
  const input = readInput(body);
  const announcement = await Announcement.findById(id);
  if (!announcement) throw notFound();
  const before = JSON.stringify(CONTENT_FIELDS.map((key) => announcement.get(key)));
  try {
    announcement.set({ ...input, updatedBy: adminId });
  } catch (err) {
    throw refusal(err);
  }
  const contentChanged = JSON.stringify(CONTENT_FIELDS.map((key) => announcement.get(key))) !== before;
  if (contentChanged) announcement.revision += 1;
  try {
    await announcement.save();
  } catch (err) {
    throw refusal(err);
  }
  return { announcement: announcement.toObject(), contentChanged };
}

async function remove(id) {
  const announcement = await Announcement.findByIdAndDelete(id).lean();
  if (!announcement) throw notFound();
  await AnnouncementDismissal.deleteMany({ announcementId: announcement._id });
  return announcement;
}

/** Liste pour l'admin, avec le nombre de clients qui ont fermé la version actuelle. */
async function list(now = new Date()) {
  const announcements = await Announcement.find().sort({ startsAt: -1, _id: -1 }).lean();
  const counts = await AnnouncementDismissal.aggregate([
    { $match: { announcementId: { $in: announcements.map((a) => a._id) } } },
    { $group: { _id: { id: '$announcementId', revision: '$revision' }, n: { $sum: 1 } } },
  ]);
  const closedBy = (a) => counts
    .filter((c) => String(c._id.id) === String(a._id) && c._id.revision >= a.revision)
    .reduce((sum, c) => sum + c.n, 0);
  const stateOf = (a) => {
    if (!a.isActive) return 'draft';
    if (a.startsAt > now) return 'scheduled';
    if (a.endsAt && a.endsAt <= now) return 'ended';
    return 'live';
  };
  return announcements.map((a) => ({ ...a, state: stateOf(a), dismissedCount: closedBy(a) }));
}

module.exports = {
  CONTENT_FIELDS, FIELDS, currentFor, dismiss, create, update, remove, list, publicView,
  STYLES: Announcement.STYLES, LIMITS: Announcement.LIMITS,
};
