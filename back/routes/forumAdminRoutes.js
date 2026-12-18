'use strict';
// Modération du forum.

const express = require('express');
const ForumCategory = require('../models/ForumCategory');
const ForumThread = require('../models/ForumThread');
const ForumReply = require('../models/ForumReply');
const { protect, admin } = require('../middleware/authMiddleware');
const { logAdmin } = require('../utils/activityLogger');
const { BadRequest, text, pageOf, requireIds } = require('../utils/input');

const router = express.Router();
router.use(protect, admin);
requireIds(router, 'id');

const notFound = (what) => new BadRequest(`${what} introuvable.`, { status: 404 });
const alive = (id) => ({ _id: id, isDeleted: false });

/** Champs d'une catégorie ; un type inattendu est refusé. */
function readCategory(body) {
  const fields = {};
  if (body.name !== undefined) fields.name = text(body.name, 'Nom', { min: 1, max: 100 });
  if (body.description !== undefined) fields.description = text(body.description, 'Description', { max: 500 });
  if (body.icon !== undefined) fields.icon = text(body.icon, 'Icône', { max: 60 }) || 'MessageSquare';
  if (body.order !== undefined) {
    const order = Number(body.order);
    if (!Number.isFinite(order) || typeof body.order === 'object') throw new BadRequest('Ordre : nombre attendu.');
    fields.order = order;
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new BadRequest('État : vrai ou faux attendu.');
    fields.isActive = body.isActive;
  }
  return fields;
}

const slugOf = (name) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

router.post('/categories', async (req, res) => {
  const { isActive, ...fields } = readCategory(req.body);
  if (!fields.name) throw new BadRequest('Le nom est requis.');
  const slug = slugOf(fields.name);
  if (!slug) throw new BadRequest('Le nom doit contenir au moins une lettre ou un chiffre.');
  if (await ForumCategory.exists({ slug })) throw new BadRequest('Une catégorie avec ce nom existe déjà.', { status: 409 });
  const category = await ForumCategory.create({ ...fields, slug });
  await logAdmin(req, 'FORUM_CATEGORY_CREATE', { categoryId: category._id, name: category.name });
  res.status(201).json({ success: true, data: category });
});

router.patch('/categories/:id', async (req, res) => {
  const updates = readCategory(req.body);
  const category = await ForumCategory.findByIdAndUpdate(req.params.id, { $set: updates }, { returnDocument: 'after', runValidators: true });
  if (!category) throw notFound('Catégorie');
  await logAdmin(req, 'FORUM_CATEGORY_UPDATE', { categoryId: category._id, updates });
  res.json({ success: true, data: category });
});

/** Épingler/désépingler, fermer/rouvrir : bascule atomique, sans faire remonter le sujet dans le fil. */
const toggle = (field, onAction, offAction) => async (req, res) => {
  const thread = await ForumThread.findOneAndUpdate(
    alive(req.params.id), [{ $set: { [field]: { $not: [`$${field}`] } } }],
    { returnDocument: 'after', timestamps: false, updatePipeline: true },
  ).lean();
  if (!thread) throw notFound('Discussion');
  await logAdmin(req, thread[field] ? onAction : offAction, { threadId: thread._id, title: thread.title });
  res.json({ success: true, data: { _id: thread._id, [field]: thread[field] } });
};
router.patch('/threads/:id/pin', toggle('isPinned', 'FORUM_THREAD_PIN', 'FORUM_THREAD_UNPIN'));
router.patch('/threads/:id/close', toggle('isClosed', 'FORUM_THREAD_CLOSE', 'FORUM_THREAD_REOPEN'));

// Suppressions réversibles en base : la publication et ses réponses sont masquées.
router.delete('/threads/:id', async (req, res) => {
  const thread = await ForumThread.findByIdAndUpdate(req.params.id, { $set: { isDeleted: true } }, { returnDocument: 'after' }).lean();
  if (!thread) throw notFound('Discussion');
  await ForumReply.updateMany({ thread: thread._id }, { $set: { isDeleted: true } });
  await logAdmin(req, 'FORUM_THREAD_DELETE', { threadId: thread._id, title: thread.title });
  res.json({ success: true, message: 'Discussion supprimée.' });
});

router.delete('/replies/:id', async (req, res) => {
  // Seulement une réponse encore visible : une double suppression fausserait le compteur du fil.
  const reply = await ForumReply.findOneAndUpdate(alive(req.params.id), { $set: { isDeleted: true } }, { returnDocument: 'after' }).lean();
  if (!reply) throw new BadRequest('Réponse introuvable ou déjà supprimée.', { status: 404 });
  await ForumThread.updateOne({ _id: reply.thread }, { $inc: { replyCount: -1 } });
  await logAdmin(req, 'FORUM_REPLY_DELETE', { replyId: reply._id, threadId: reply.thread });
  res.json({ success: true, message: 'Réponse supprimée.' });
});

router.get('/threads', async (req, res) => {
  const { page, limit, skip } = pageOf(req.query, { limit: 20, max: 50 });
  const filter = req.query.deleted === 'true' ? { isDeleted: true } : {};
  const [threads, total] = await Promise.all([
    ForumThread.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('author', 'name email').populate('category', 'name slug').lean(),
    ForumThread.countDocuments(filter),
  ]);
  res.json({ success: true, data: { threads, pagination: { total, page, pages: Math.ceil(total / limit), limit } } });
});

module.exports = router;
