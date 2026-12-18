'use strict';
// Forum public. La modération est dans routes/forumAdminRoutes.js.

const express = require('express');
const rateLimit = require('express-rate-limit');

const ForumCategory = require('../models/ForumCategory');
const ForumThread = require('../models/ForumThread');
const ForumReply = require('../models/ForumReply');
const ForumReaction = require('../models/ForumReaction');
const SystemSettings = require('../models/SystemSettings');
const { protect } = require('../middleware/authMiddleware');
const { receiveImage, storeImage } = require('../utils/imageUpload');
const { extractYoutubeId } = require('../utils/youtube');
const { findProduct, withProducts } = require('../utils/forumProduct');
const { readSession } = require('../utils/session');
const { BadRequest, isId, text, pageOf, requireIds } = require('../utils/input');

const router = express.Router();
requireIds(router, 'id');

const THREAD_TYPES = ['question', 'discussion', 'tutorial'];
const PRODUCT_GONE = 'Ce service n\'est plus disponible. Choisissez-en un autre.';
const notFound = (message = 'Discussion introuvable.') => new BadRequest(message, { status: 404 });

// Forum désactivé par l'administration : aucune route ne répond, même si le menu est contourné.
router.use(async (req, res, next) => {
  const settings = await SystemSettings.getSettings();
  if (!settings.forumEnabled) throw new BadRequest('Le forum est actuellement indisponible.', { status: 403, code: 'FORUM_DISABLED' });
  next();
});

// Compteurs par compte, placés après `protect`.
const perAccount = (max, message) => rateLimit({
  windowMs: 15 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => String(req.user._id),
  handler: (req, res) => res.status(429).json({ success: false, message }),
});
const publishLimiter = perAccount(10, 'Trop de publications. Réessayez dans 15 minutes.');
const replyLimiter = perAccount(30, 'Trop de réponses. Réessayez dans 15 minutes.');
const reactLimiter = perAccount(200, 'Trop d\'actions. Réessayez dans 15 minutes.');

// ─── Ce que voit un visiteur ─────────────────────────────────────────────────
const STAFF = ['admin', 'utilisateur-employer'];
/** Le nom suffit ; le rôle n'est dit que pour l'équipe, l'identifiant du compte jamais. */
const publicAuthor = (author) => (author ? { name: author.name, ...(STAFF.includes(author.role) ? { role: author.role } : {}) } : null);
const AUTHOR = { path: 'author', select: 'name role' };

/** Publications telles que le site les affiche : auteur public, réactions du visiteur, service lié. */
async function present(threads, userId) {
  const mine = userId && threads.length
    ? await ForumReaction.find({ user: userId, thread: { $in: threads.map((t) => t._id) } }).lean()
    : [];
  const reactions = new Map(mine.map((r) => [`${r.thread}:${r.kind}`, r.value]));
  return withProducts(threads.map((t) => ({
    ...t,
    author: publicAuthor(t.author),
    isMine: Boolean(userId && t.author && String(t.author._id) === String(userId)),
    myLike: reactions.has(`${t._id}:like`),
    myRating: reactions.get(`${t._id}:rating`) || 0,
  })));
}

const viewerOf = (req) => readSession(req)?.id || null;

async function listThreads(req, filter) {
  const { page, limit, skip } = pageOf(req.query, { limit: 20, max: 50 });
  const [threads, total] = await Promise.all([
    ForumThread.find(filter).select('-isDeleted -__v')
      .sort({ isPinned: -1, lastReplyAt: -1, _id: -1 }).skip(skip).limit(limit)
      .populate(AUTHOR).populate('category', 'name slug').lean(),
    ForumThread.countDocuments(filter),
  ]);
  return { threads: await present(threads, viewerOf(req)), pagination: { total, page, pages: Math.ceil(total / limit), limit } };
}

// ─── Lecture ─────────────────────────────────────────────────────────────────
router.get('/categories', async (req, res) => {
  const [categories, counts] = await Promise.all([
    ForumCategory.find({ isActive: true }).sort({ order: 1 }).lean(),
    ForumThread.aggregate([{ $match: { isDeleted: false } }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
  ]);
  const countOf = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json({ success: true, data: categories.map((c) => ({ ...c, threadCount: countOf.get(String(c._id)) || 0 })) });
});

router.get('/threads', async (req, res) => {
  const active = await ForumCategory.find({ isActive: true }).distinct('_id');
  res.json({ success: true, data: await listThreads(req, { category: { $in: active }, isDeleted: false }) });
});

router.get('/categories/:slug/threads', async (req, res) => {
  const category = await ForumCategory.findOne({ slug: req.params.slug, isActive: true }).lean();
  if (!category) throw notFound('Catégorie introuvable.');
  res.json({ success: true, data: { category, ...(await listThreads(req, { category: category._id, isDeleted: false })) } });
});

router.get('/threads/:id', async (req, res) => {
  const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false })
    .select('-isDeleted -__v').populate(AUTHOR).populate('category', 'name slug').lean();
  if (!thread) throw notFound();

  const { page, limit, skip } = pageOf(req.query, { limit: 20, max: 50 });
  const filter = { thread: thread._id, isDeleted: false };
  const [replies, total] = await Promise.all([
    ForumReply.find(filter).select('-isDeleted -__v').sort({ createdAt: 1 }).skip(skip).limit(limit).populate(AUTHOR).lean(),
    ForumReply.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: {
      thread: (await present([thread], viewerOf(req)))[0],
      replies: replies.map((r) => ({ ...r, author: publicAuthor(r.author) })),
      pagination: { total, page, pages: Math.ceil(total / limit), limit },
    },
  });
});

// ─── Publication ─────────────────────────────────────────────────────────────
async function storeThreadImage(file) {
  try {
    return await storeImage(file.buffer, { folder: 'forum' });
  } catch (err) {
    console.error('[FORUM] Envoi image :', err.message);
    return null;
  }
}

// multipart/form-data quand une image est jointe, JSON sinon.
router.post('/threads', protect, publishLimiter, receiveImage, async (req, res) => {
  const { categoryId, type, videoUrl, productId } = req.body;
  const title = text(req.body.title, 'Titre', { max: 200 });
  const body = text(req.body.body, 'Contenu', { max: 10000 });
  if (!title || !body || !categoryId) throw new BadRequest('Titre, contenu et catégorie sont requis.');
  if (!isId(categoryId)) throw new BadRequest('Catégorie invalide.');
  if (!await ForumCategory.exists({ _id: categoryId, isActive: true })) throw notFound('Catégorie introuvable.');

  const safeType = THREAD_TYPES.includes(type) ? type : 'question';
  const youtubeId = safeType === 'tutorial' ? extractYoutubeId(videoUrl) : '';
  if (youtubeId === null) throw new BadRequest('Collez un lien YouTube valide pour le tutoriel.');
  if (req.file && safeType !== 'question') throw new BadRequest('L\'image est réservée aux questions.');
  if (productId && !(await findProduct(productId))) throw new BadRequest(PRODUCT_GONE);

  const thread = new ForumThread({
    title, body, category: categoryId, author: req.user._id, type: safeType, youtubeId,
    productId: productId || null,
    lastReplyAt: new Date(), // une publication neuve se place en haut du fil
  });
  await thread.validate(); // avant l'envoi de l'image : rien n'est stocké pour une demande refusée
  if (req.file) {
    const imageUrl = await storeThreadImage(req.file);
    if (!imageUrl) return res.status(502).json({ success: false, message: 'L\'image n\'a pas pu être enregistrée. Réessayez avec une autre image.' });
    thread.imageUrl = imageUrl;
  }
  await thread.save();

  const saved = await ForumThread.findById(thread._id).select('-isDeleted -__v').populate(AUTHOR).populate('category', 'name slug').lean();
  return res.status(201).json({ success: true, data: (await present([saved], req.user.id))[0] });
});

router.post('/threads/:id/replies', protect, replyLimiter, async (req, res) => {
  const body = text(req.body.body, 'Réponse', { min: 2, max: 5000 });
  const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false }).select('isClosed').lean();
  if (!thread) throw notFound();
  if (thread.isClosed) throw new BadRequest('Cette discussion est fermée.', { status: 403 });

  const reply = await ForumReply.create({ body, thread: thread._id, author: req.user._id });
  await ForumThread.updateOne({ _id: thread._id }, { $inc: { replyCount: 1 }, $set: { lastReplyAt: new Date() } });
  res.status(201).json({
    success: true,
    data: { _id: reply._id, thread: reply.thread, body: reply.body, createdAt: reply.createdAt, author: publicAuthor(req.user) },
  });
});

// Service de la boutique lié à une publication : l'auteur ou un admin ; null le retire.
router.put('/threads/:id/product', protect, reactLimiter, async (req, res) => {
  const { productId } = req.body;
  const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false }).select('author').lean();
  if (!thread) throw notFound();
  if (req.user.role !== 'admin' && String(thread.author) !== req.user.id) {
    throw new BadRequest('Seul l\'auteur peut modifier cette publication.', { status: 403 });
  }
  const product = productId === null ? null : await findProduct(productId);
  if (productId !== null && !product) throw new BadRequest(PRODUCT_GONE);
  await ForumThread.updateOne({ _id: thread._id }, { $set: { productId: product?._id || null } }, { timestamps: false });
  res.json({ success: true, data: { product } });
});

// ─── Réactions ───────────────────────────────────────────────────────────────
// { liked: true|false } plutôt qu'une bascule : un double clic ou une requête rejouée ne compte qu'une fois.
router.put('/threads/:id/like', protect, reactLimiter, async (req, res) => {
  const { liked } = req.body;
  if (typeof liked !== 'boolean') throw new BadRequest('Demande invalide.');
  const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false }).select('likeCount').lean();
  if (!thread) throw notFound();

  const key = { thread: thread._id, user: req.user._id, kind: 'like' };
  let change = 0;
  if (liked) {
    try {
      await ForumReaction.create(key);
      change = 1;
    } catch (err) {
      if (err.code !== 11000) throw err; // déjà aimé
    }
  } else {
    change = -(await ForumReaction.deleteOne(key)).deletedCount;
  }
  const updated = change
    ? await ForumThread.findByIdAndUpdate(thread._id, { $inc: { likeCount: change } }, { returnDocument: 'after', timestamps: false }).lean()
    : thread;
  res.json({ success: true, data: { likeCount: updated.likeCount || 0, myLike: liked } });
});

router.put('/threads/:id/rating', protect, reactLimiter, async (req, res) => {
  const { stars } = req.body;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new BadRequest('La note doit être comprise entre 1 et 5.');
  const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false }).select('author').lean();
  if (!thread) throw notFound();
  if (String(thread.author) === req.user.id) throw new BadRequest('Vous ne pouvez pas noter votre propre publication.', { status: 403 });

  // Rend l'ancienne note : la moyenne est corrigée de la différence, sans relire toutes les notes.
  const save = () => ForumReaction.findOneAndUpdate(
    { thread: thread._id, user: req.user._id, kind: 'rating' }, { $set: { value: stars } }, { upsert: true },
  ).lean();
  const previous = await save().catch((err) => {
    if (err.code === 11000) return save(); // première note envoyée deux fois en même temps
    throw err;
  });
  const updated = await ForumThread.findByIdAndUpdate(
    thread._id,
    { $inc: { ratingSum: stars - (previous?.value || 0), ratingCount: previous ? 0 : 1 } },
    { returnDocument: 'after', timestamps: false },
  ).lean();
  res.json({ success: true, data: { ratingCount: updated.ratingCount, ratingSum: updated.ratingSum, myRating: stars } });
});

module.exports = router;
