// back/routes/orderRoutes.js
const express    = require('express');
const router     = express.Router();
const mongoose   = require('mongoose');
const { protect, admin } = require('../middleware/authMiddleware');
const Order    = require('../models/Order');
const Service  = require('../models/Service');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const User     = require('../models/User');
const Notification = require('../models/Notification');
const ProviderService = require('../models/ProviderService');
const { notifyAllAdmins } = require('../utils/notifications');
const { enqueueOrder }   = require('../services/providerEngine');
const { sendOrderStatus, sendOrderConfirmation, sendAdminNewOrder } = require('../utils/sendEmail');
const { randomBytes } = require('crypto');
const License          = require('../models/License');
const computeExpiresAt = require('../utils/computeExpiresAt');

// Extrait la première valeur significative de deliveryData pour servir de clé de licence
const extractLicenseKey = (deliveryData) => {
  if (!deliveryData) return null;
  const prio = ['unlockCode', 'licenseKey', 'accessCode', 'password', 'code', 'key', 'result'];
  for (const k of prio) {
    if (deliveryData[k]) return String(deliveryData[k]);
  }
  const vals = Object.values(deliveryData).filter(v => v);
  return vals.length ? String(vals[0]) : null;
};

// ─── Utilitaire notification ──────────────────────────────────────────────────
const createNotification = async ({ userId, title, message, type = 'info' }) => {
  try {
    await Notification.create({ userId, title, message, type });
  } catch (err) {
    console.warn('⚠️ Notification non envoyée:', err.message);
  }
};

// ─── Utilitaire : corriger le rôle avant save ─────────────────────────────────
const fixUserRole = (user) => {
  const validRoles = ['client', 'admin', 'utilisateur-employer'];
  if (!validRoles.includes(user.role)) {
    console.warn(`[AUDIT] Rôle invalide "${user.role}" corrigé → "client" pour ${user.email}`);
    user.role = 'client';
  }
};


// ✅ GET /api/orders/my — Commandes de l'utilisateur connecté
router.get('/my', protect, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const orders = await Order.find({ userId })
      .populate('userId',        'name email balance role')
      .populate('serviceId',     'name category price deliveryTime fieldsRequired licenseDuration')
      .populate('catalogItemId', 'licenseDuration')
      .sort({ createdAt: -1 });

    const data = orders.map(o => {
      const obj = o.toObject({ virtuals: true });
      // Expiration uniquement sur les commandes effectivement terminées
      if (obj.status === 'Terminé') {
        const dur = obj.serviceId?.licenseDuration || obj.catalogItemId?.licenseDuration;
        if (dur && (dur.years || dur.months || dur.days || dur.hours)) {
          const base = obj.completedAt || obj.providerTerminalAt || obj.createdAt;
          obj.expiresAt = computeExpiresAt(base, dur);
        }
      }
      return obj;
    });

    res.json({ success: true, count: data.length, data });
  } catch (error) {
    console.error('Erreur commandes utilisateur:', error);
    res.status(500).json({ success: false, message: 'Erreur lors du chargement de vos commandes' });
  }
});

// ✅ GET /api/orders/admin/:id — Détail complet (admin)
router.get('/admin/:id', protect, admin, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('userId',    'name email balance role createdAt isActive employeeCode')
      .populate('serviceId', 'name category price deliveryTime fieldsRequired description');

    if (!order) return res.status(404).json({ success: false, message: 'Commande non trouvée' });
    res.json({ success: true, data: order });
  } catch (error) {
    console.error('Erreur détail commande admin:', error);
    res.status(500).json({ success: false, message: 'Erreur lors du chargement de la commande' });
  }
});

// ✅ PUT /api/orders/admin/:id — Mettre à jour statut + livraison (admin)
router.put('/admin/:id', protect, admin, async (req, res) => {
  try {
    const { status, deliveryData, adminNotes } = req.body;

    const updateFields = {};
    if (status)                   updateFields.status = status;
    if (deliveryData)             updateFields.deliveryData = deliveryData;
    if (adminNotes !== undefined) updateFields.adminNotes = adminNotes;

    const order = await Order.findByIdAndUpdate(req.params.id, { $set: updateFields }, { new: true })
      .populate('userId',       'name email balance role createdAt isActive language')
      .populate('serviceId',    'name category price deliveryTime fieldsRequired licenseDuration')
      .populate('catalogItemId','name licenseDuration');

    if (!order) return res.status(404).json({ success: false, message: 'Commande non trouvée' });

    // ✅ Notifier le client dès que des identifiants/données de livraison sont envoyés
    if (deliveryData && Object.keys(deliveryData).length > 0 && order.userId?._id) {
      await createNotification({
        userId:  order.userId._id,
        title:   '🔑 Identifiants disponibles',
        message: `Les identifiants pour votre commande "${order.serviceDetails?.name || 'Service'}" sont prêts. Consultez votre commande pour les récupérer.`,
        type:    'success',
      });
    }

    // Email de notification de statut de commande — non bloquant
    if (status && order.userId?.email) {
      const serviceName = order.serviceDetails?.name || order.serviceId?.name || 'Service';
      const emailOpts = order.deliveryData ? { deliveryData: order.deliveryData } : {};
      sendOrderStatus(order.userId, serviceName, status, emailOpts).catch(() => {});
    }

    // Création automatique de licence si le service ou l'item catalogue a une durée configurée
    if (order.status === 'Terminé') {
      let dur = null;
      let productName = order.serviceDetails?.name || 'Service';
      if (order.serviceId) {
        const svc = order.serviceId.licenseDuration
          ? order.serviceId
          : await Service.findById(order.serviceId._id || order.serviceId).select('licenseDuration name').lean().catch(() => null);
        if (svc) { dur = svc.licenseDuration; productName = svc.name || productName; }
      }
      if (!dur && order.catalogItemId) {
        const ci = order.catalogItemId.licenseDuration
          ? order.catalogItemId
          : await ProviderCatalogItem.findById(order.catalogItemId._id || order.catalogItemId).select('licenseDuration name').lean().catch(() => null);
        if (ci) { dur = ci.licenseDuration; productName = ci.name || productName; }
      }
      const hasDur = dur && (dur.years > 0 || dur.months > 0 || dur.days > 0 || dur.hours > 0);
      if (hasDur) {
        const activatedAt = new Date();
        const expiryDate  = new Date(activatedAt);
        if (dur.years)  expiryDate.setFullYear(expiryDate.getFullYear() + dur.years);
        if (dur.months) {
          const m = expiryDate.getMonth() + dur.months;
          expiryDate.setMonth(m);
          if (expiryDate.getMonth() !== m % 12) expiryDate.setDate(0);
        }
        if (dur.days)   expiryDate.setDate(expiryDate.getDate() + dur.days);
        if (dur.hours)  expiryDate.setHours(expiryDate.getHours() + dur.hours);
        const licKey = extractLicenseKey(deliveryData) || randomBytes(16).toString('hex');
        const userId = order.userId?._id || order.userId;
        await License.create({
          user:        userId,
          orderId:     order._id,
          productName,
          key:         licKey,
          activatedAt,
          expiryDate,
        }).catch(err => { if (err.code !== 11000) console.error('[License] create failed (orderRoutes):', err.message); });
      }
    }

    res.json({ success: true, data: order });
  } catch (error) {
    console.error('Erreur mise à jour commande:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de la mise à jour' });
  }
});

// ✅ GET /api/orders/:id — Détail d'une commande (propriétaire ou admin)
router.get('/:id', protect, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('serviceId', 'name category price fieldsRequired');

    if (!order) return res.status(404).json({ success: false, message: 'Commande non trouvée' });

    const userId = req.user.id || req.user._id;
    if (order.userId.toString() !== userId.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Accès non autorisé' });
    }

    res.json({ success: true, data: order });
  } catch (error) {
    console.error('Erreur détail commande:', error);
    res.status(500).json({ success: false, message: 'Erreur lors du chargement de la commande' });
  }
});

// ✅ POST /api/orders — Créer une commande + déduire le solde
router.post('/', protect, async (req, res) => {
  const userId = req.user.id || req.user._id;
  const { serviceId, catalogItemId, userSubmittedData = {}, quantity, idempotencyKey } = req.body;

  // F32 fix : valider serviceId comme ObjectId valide ; limiter la taille de userSubmittedData
  if (serviceId && !mongoose.Types.ObjectId.isValid(serviceId)) {
    return res.status(400).json({ success: false, message: 'serviceId invalide.' });
  }
  if (catalogItemId && !mongoose.Types.ObjectId.isValid(catalogItemId)) {
    return res.status(400).json({ success: false, message: 'catalogItemId invalide.' });
  }
  const rawDataStr = JSON.stringify(userSubmittedData);
  if (rawDataStr.length > 4096) {
    return res.status(400).json({ success: false, message: 'Les données soumises dépassent la taille maximale autorisée (4 Ko).' });
  }

  // F08 : idempotence — si une commande avec cette clé existe déjà pour ce client, la renvoyer
  if (idempotencyKey) {
    try {
      const existing = await Order.findOne({ idempotencyKey, userId });
      if (existing) {
        const userNow = await User.findById(userId, 'balance');
        return res.status(200).json({ success: true, data: existing, duplicate: true, newBalance: userNow?.balance });
      }
    } catch { /* ignorer — continuer normalement */ }
  }

  // ─── Branche catalogue fournisseur ─────────────────────────────────────────
  if (catalogItemId) {
    try {
      const item = await ProviderCatalogItem.findById(catalogItemId).lean();
      if (!item)             return res.status(404).json({ success: false, message: 'Produit introuvable' });
      if (!item.isPublished) return res.status(400).json({ success: false, message: 'Ce produit n\'est pas disponible' });
      if (!item.available || item.removedAt) return res.status(400).json({ success: false, message: 'Produit temporairement indisponible' });
      if (item.sellingPrice == null) return res.status(400).json({ success: false, message: 'Prix de vente non configuré pour ce produit' });

      // Valider les champs requis AVANT le débit (F04 fix)
      const fieldErrors = [];
      const dataToStore = {};
      for (const field of (item.fields || [])) {
        const val = userSubmittedData[field.name];
        if (field.required && (!val || String(val).trim() === '')) {
          fieldErrors.push(`Le champ "${field.label || field.name}" est requis`);
          continue;
        }
        if (val && field.regex) {
          try { if (!new RegExp(field.regex).test(String(val))) fieldErrors.push(`Format invalide pour "${field.label || field.name}"`); }
          catch { /* regex invalide → ignorer */ }
        }
        if (val !== undefined && val !== '') dataToStore[field.name] = val;
      }
      if (fieldErrors.length) return res.status(400).json({ success: false, message: 'Données invalides', errors: fieldErrors });

      // Résolution de la quantité pour les articles Credit
      let catQty = 1;
      const catQtyKey = Object.keys(userSubmittedData).find(k => /^(quantity|qty|credits?)$/i.test(k));
      if (catQtyKey) {
        const qv = Number(userSubmittedData[catQtyKey]);
        if (Number.isInteger(qv) && qv >= 1) catQty = qv;
      }
      if ((quantity !== undefined && quantity !== null) && Number(quantity) > 1) {
        catQty = Number(quantity); // top-level quantity prioritaire si > 1
      }
      // Validation min/max — prend le plus restrictif entre la config fournisseur (quantity.min/max)
      // et l'override admin (minQuantity/maxQuantity), tous deux lus depuis la DB
      const providerMin = (item.quantity?.min != null && Number.isFinite(Number(item.quantity.min))) ? Number(item.quantity.min) : 1;
      const adminMin    = (item.minQuantity    != null && Number.isFinite(Number(item.minQuantity)))    ? Number(item.minQuantity)    : 1;
      const catMinQty   = Math.max(providerMin, adminMin);

      const providerMax = (item.quantity?.max != null && Number.isFinite(Number(item.quantity.max))) ? Number(item.quantity.max) : null;
      const adminMax    = (item.maxQuantity    != null && Number.isFinite(Number(item.maxQuantity)))    ? Number(item.maxQuantity)    : null;
      const catMaxQty   = (providerMax != null && adminMax != null) ? Math.min(providerMax, adminMax)
                        : (providerMax ?? adminMax);

      if (catQty < catMinQty) return res.status(400).json({ success: false, message: `Quantité minimale : ${catMinQty}` });
      if (catMaxQty !== null && catQty > catMaxQty) return res.status(400).json({ success: false, message: `Quantité maximale : ${catMaxQty}` });
      const catAmount = item.sellingPrice * catQty;

      const catMap = { '0': 'IMEI', 'imei': 'IMEI', '1': 'Server', 'server': 'Server', '2': 'Rental', 'remote': 'Rental', 'rental': 'Rental' };
      const category = catMap[String(item.serviceType || '').toLowerCase()] || 'IMEI';
      const transactionId = `TXN-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;

      // Débit atomique : montant total (qty × prix unitaire)
      const user = await User.findOneAndUpdate(
        { _id: userId, balance: { $gte: catAmount } },
        { $inc: { balance: -catAmount } },
        { new: true }
      );
      if (!user) {
        const exists = await User.exists({ _id: userId });
        if (!exists) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
        return res.status(400).json({ success: false, message: 'Solde insuffisant' });
      }

      // Créer la commande — rembourser si échec
      let order;
      try {
        order = await Order.create({
          userId,
          catalogItemId: item._id,
          providerId:    item.providerId,
          serviceDetails: { name: item.name, price: item.sellingPrice, category },
          userSubmittedData: dataToStore,
          amount:        catAmount,
          quantity:      catQty,
          transactionId,
          status:        'En cours',
          providerState: 'queued',
          providerProductId: String(item.externalId),
          ...(idempotencyKey ? { idempotencyKey } : {}),
        });
      } catch (createErr) {
        await User.findByIdAndUpdate(userId, { $inc: { balance: catAmount } }).catch(() => {});
        if (createErr.name === 'ValidationError') {
          const msgs = Object.values(createErr.errors || {}).map(e => e.message).join('; ');
          return res.status(400).json({ success: false, message: msgs || createErr.message });
        }
        console.error('[ORDER CATALOGUE] Create error:', createErr.message);
        return res.status(500).json({ success: false, message: 'Erreur lors de la création de la commande.' });
      }

      console.log(`💳 Commande catalogue: ${user.email} -${catAmount} FG (qty:${catQty}) → solde: ${user.balance} FG`);

      await createNotification({
        userId: user._id,
        title:  '🛒 Commande confirmée',
        message: catQty > 1
          ? `Votre commande "${item.name}" (${catQty} crédits) a été enregistrée. Montant débité : ${new Intl.NumberFormat('fr-FR').format(catAmount)} FG.`
          : `Votre commande "${item.name}" a été enregistrée. Traitement automatique en cours. Montant débité : ${new Intl.NumberFormat('fr-FR').format(catAmount)} FG.`,
        type: 'success',
      });
      notifyAllAdmins({
        title:   '🛒 Nouvelle commande catalogue',
        message: `${user.name} a commandé "${item.name}"${catQty > 1 ? ` (${catQty} crédits)` : ''} — ${new Intl.NumberFormat('fr-FR').format(catAmount)} FG.`,
        type: 'info',
      }).catch(() => {});

      // Emails non-bloquants
      sendOrderConfirmation(
        { email: user.email, name: user.name, language: user.language },
        { orderId: order._id, serviceName: item.name, amount: catAmount, quantity: catQty, date: order.createdAt }
      ).catch(() => {});
      sendAdminNewOrder({
        clientName: user.name, clientEmail: user.email,
        serviceName: item.name, amount: catAmount, quantity: catQty,
        orderId: order._id, date: order.createdAt,
      }).catch(() => {});

      return res.status(201).json({
        success:    true,
        data:       order,
        order:      { _id: order._id, transactionId, serviceName: item.name, servicePrice: catAmount, status: order.status },
        newBalance: user.balance,
      });
    } catch (error) {
      console.error('Erreur commande catalogue:', error);
      return res.status(500).json({ success: false, message: 'Erreur serveur lors de la création de la commande' });
    }
  }

  // ─── Branche service manuel ─────────────────────────────────────────────────
  if (!serviceId) {
    return res.status(400).json({ success: false, message: 'serviceId ou catalogItemId requis' });
  }

  try {
    const service = await Service.findById(serviceId);
    if (!service) return res.status(404).json({ success: false, message: 'Service non trouvé' });
    if (service.active === false) return res.status(400).json({ success: false, message: 'Ce service n\'est pas disponible actuellement.' });

    // F11 : validation quantité — entier strict, bornes, Credit uniquement si > 1
    // Résolution de la quantité : paramètre top-level `quantity` OU champ dans userSubmittedData
    // (cas où le champ est nommé différemment en base, ex. 'Quantity', 'qty', 'credits')
    let resolvedQty = quantity;
    if ((resolvedQty === undefined || resolvedQty === null || Number(resolvedQty) <= 1) &&
        service.category === 'Credit' && userSubmittedData) {
      const qKey = Object.keys(userSubmittedData).find(k => /^(quantity|qty|credits?)$/i.test(k));
      if (qKey) {
        const fromData = Number(userSubmittedData[qKey]);
        if (Number.isInteger(fromData) && fromData > 1) resolvedQty = fromData;
      }
    }

    // Vérifier que le service est actif
    if (service.isActive === false) {
      return res.status(400).json({ success: false, message: 'Ce service n\'est pas disponible actuellement.' });
    }

    // ✅ Calcul du montant final — toujours recalculé côté serveur (sécurité)
    let finalQty = 1;
    let finalAmount = service.price;
    if (resolvedQty !== undefined && resolvedQty !== null && String(resolvedQty) !== '') {
      const rawQty = Number(resolvedQty);
      if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty < 1) {
        return res.status(400).json({ success: false, message: 'La quantité doit être un entier positif.' });
      }
      if (rawQty > 1 && service.category !== 'Credit') {
        return res.status(400).json({ success: false, message: 'La quantité > 1 n\'est autorisée que pour les services de type Crédit.' });
      }
      const minQ = service.minQuantity || 1;
      const maxQ = service.maxQuantity || 0;
      if (rawQty < minQ) return res.status(400).json({ success: false, message: `Quantité minimale : ${minQ}.` });
      if (maxQ > 0 && rawQty > maxQ) return res.status(400).json({ success: false, message: `Quantité maximale : ${maxQ}.` });
      finalQty = rawQty;
      finalAmount = service.price * finalQty;
    }

    // F05 : retirer quantity de userSubmittedData
    const rawData = { ...(userSubmittedData || {}) };
    delete rawData.quantity;

    // F10 : valider les champs selon service.fieldsRequired
    const fieldErrors = [];
    const cleanData   = {};
    const allowedNames = new Set((service.fieldsRequired || []).map(f => f.name));
    for (const key of Object.keys(rawData)) {
      if (!allowedNames.has(key)) fieldErrors.push(`Champ inconnu : "${key}"`);
    }
    for (const field of (service.fieldsRequired || [])) {
      if (field.name === 'quantity') continue; // géré séparément via le param `quantity` de haut niveau
      const val = rawData[field.name];
      if (field.required && (!val || String(val).trim() === '')) {
        fieldErrors.push(`Le champ "${field.label || field.name}" est requis`);
        continue;
      }
      if (val && field.regex) {
        try { if (!new RegExp(field.regex).test(String(val))) fieldErrors.push(`Format invalide pour "${field.label || field.name}"`); }
        catch { /* regex invalide → ignorer */ }
      }
      if (field.maxLength && val && String(val).length > field.maxLength) {
        fieldErrors.push(`"${field.label || field.name}" dépasse la longueur maximale (${field.maxLength})`);
      }
      if (val !== undefined && val !== '') cleanData[field.name] = val;
    }
    if (fieldErrors.length) return res.status(400).json({ success: false, message: 'Données invalides', errors: fieldErrors });

    // Débit atomique : vérifie le solde ET déduit en une seule opération MongoDB
    // → impossible pour deux commandes simultanées de débiter le même solde deux fois
    const user = await User.findOneAndUpdate(
      { _id: userId, balance: { $gte: finalAmount } },
      { $inc: { balance: -finalAmount } },
      { new: true }
    );
    if (!user) {
      const exists = await User.exists({ _id: userId });
      if (!exists) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
      return res.status(400).json({ success: false, message: 'Solde insuffisant' });
    }

    // Créer la commande — rembourser si échec
    let order;
    try {
      order = await Order.create({
        userId,
        serviceId,
        serviceDetails: { name: service.name, price: service.price, category: service.category },
        userSubmittedData: cleanData,
        amount:   finalAmount,
        quantity: finalQty,
        status:   'En cours',
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });
    } catch (createErr) {
      // COMPENSATION : Order.create() a échoué → restaurer le solde atomiquement
      await User.findByIdAndUpdate(userId, { $inc: { balance: finalAmount } }).catch(() => {});
      if (createErr.name === 'ValidationError') {
        const msgs = Object.values(createErr.errors || {}).map(e => e.message).join('; ');
        return res.status(400).json({ success: false, message: msgs || createErr.message });
      }
      console.error('[ORDER] Compensation — solde restauré. Erreur:', createErr.message);
      return res.status(500).json({ success: false, message: 'Erreur lors de la création de la commande.' });
    }

    console.log(`💳 Commande OK: ${user.email} -${finalAmount} FG (qty:${finalQty}) → solde: ${user.balance} FG`);

    await createNotification({
      userId:  user._id,
      title:   '🛒 Commande confirmée',
      message: finalQty > 1
        ? `Votre commande "${service.name}" (${finalQty} crédits) a été passée. Montant débité : ${new Intl.NumberFormat('fr-FR').format(finalAmount)} FG.`
        : `Votre commande "${service.name}" a été passée. Montant débité : ${new Intl.NumberFormat('fr-FR').format(finalAmount)} FG.`,
      type: 'success',
    });

    notifyAllAdmins({
      title:   '🛒 Nouvelle commande reçue',
      message: `${user.name} a commandé "${service.name}"${finalQty > 1 ? ` (${finalQty} crédits)` : ''} — ${new Intl.NumberFormat('fr-FR').format(finalAmount)} FG.`,
      type: 'info',
    }).catch(err => console.warn('[ORDER] Notification admin non envoyée:', err.message));

    // Emails non-bloquants
    sendOrderConfirmation(
      { email: user.email, name: user.name, language: user.language },
      { orderId: order._id, serviceName: service.name, amount: finalAmount, quantity: finalQty, date: order.createdAt }
    ).catch(() => {});
    sendAdminNewOrder({
      clientName: user.name, clientEmail: user.email,
      serviceName: service.name, amount: finalAmount, quantity: finalQty,
      orderId: order._id, date: order.createdAt,
    }).catch(() => {});

    // Enqueue vers le moteur fournisseur si une association active existe
    ProviderService.findOne({ serviceId, isActive: true }).lean()
      .then(async (providerLink) => {
        if (providerLink?.providerId && providerLink?.providerServiceCode) {
          try {
            const result = await enqueueOrder(order._id, {
              providerId:          providerLink.providerId,
              providerServiceCode: providerLink.providerServiceCode,
            });
            if (!result.queued) console.warn(`[ORDER] Enqueue ignoré: ${result.reason}`);
          } catch (err) {
            console.error('[PROVIDER] Erreur enqueueOrder:', err.message);
          }
        } else {
          console.log(`[ORDER] Traitement manuel pour la commande ${order._id}`);
        }
      })
      .catch(err => console.error('[PROVIDER] Erreur vérification association fournisseur:', err.message));

    res.status(201).json({ success: true, data: order, newBalance: user.balance });

  } catch (error) {
    console.error('Erreur création commande:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de la création de la commande' });
  }
});

module.exports = router;
