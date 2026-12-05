// back/routes/adminRoutes.js


const express      = require('express');
const multer       = require('multer');
const cloudinary   = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const uploadMem = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Seules les images sont acceptées.'));
  },
});


const router       = express.Router();


const mongoose     = require('mongoose');


const crypto       = require('crypto');


const { admin, protect } = require('../middleware/authMiddleware');


const User            = require('../models/User');


const { changeUserRole, getAllEmployees } = require('../controllers/roleController');


const Service         = require('../models/Service');


const Order           = require('../models/Order');


const Ticket          = require('../models/Ticket');


const Payment         = require('../models/Payment');


const License         = require('../models/License');


const Notification    = require('../models/Notification');


const BalanceMovement = require('../models/BalanceMovement');

const { sendAdminRecharge } = require('../utils/sendEmail');




// F28 fix : machine d'Ã©tats â€” seules les transitions listÃ©es sont autorisÃ©es


const ALLOWED_TRANSITIONS = {


  'En attente': ['En cours', 'Annulé'],


  'En cours':   ['Terminé', 'Annulé', 'Échoué', 'Rejeté'],


  'en cours':   ['Terminé', 'Annulé', 'Échoué', 'Rejeté'], // anciens enregistrements lowercase


  'Échoué':     ['En cours', 'Annulé'],


  'Rejeté':     ['En cours', 'Annulé'],


  'Terminé':    [],


  'Annulé':     [],


  'Remboursé':  [],


};





// â”€â”€â”€ Utilitaire : crÃ©er une notification (non bloquante) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


const createNotification = async ({ userId, title, message, type = 'info' }) => {


  try {


    await Notification.create({ userId, title, message, type });


  } catch (err) {


    console.warn('âš ï¸ Notification non envoyÃ©e:', err.message);


  }


};





// Extrait la première valeur significative de deliveryData pour la clé de licence


const extractLicenseKey = (dd) => {


  if (!dd) return null;


  const prio = ['unlockCode', 'licenseKey', 'accessCode', 'password', 'code', 'key', 'result'];


  for (const k of prio) { if (dd[k]) return String(dd[k]); }


  const vals = Object.values(dd).filter(v => v);


  return vals.length ? String(vals[0]) : null;


};





// V-3 fix : validation ObjectId sur toutes les routes /:id de ce routeur


router.param('id', (req, res, next, id) => {


  if (!mongoose.isValidObjectId(id))


    return res.status(400).json({ error: 'Identifiant invalide.' });


  next();


});





// â”€â”€â”€ Utilisateurs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


// ─── Vérification rapide d'un utilisateur (existence + solde) ────────────────
router.get('/check-user', protect, admin, async (req, res) => {
  const { email } = req.query;
  if (!email || !email.includes('@')) {
    return res.status(400).json({ success: false, message: 'Email requis.' });
  }
  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() })
      .select('name email balance role isActive isEmailVerified').lean();
    if (!user) {
      return res.status(404).json({ success: false, exists: false, message: 'Aucun compte trouvé pour cet email.' });
    }
    return res.json({
      success: true, exists: true,
      name:    user.name,
      email:   user.email,
      balance: user.balance,
      role:    user.role,
      isActive: user.isActive,
      isEmailVerified: user.isEmailVerified,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

router.get('/users', protect, admin, async (req, res) => {


  try {


    const page  = Math.max(1, parseInt(req.query.page)  || 1);


    const limit = Math.min(100, parseInt(req.query.limit) || 20);


    const skip  = (page - 1) * limit;





    const [users, total] = await Promise.all([


      User.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit),


      User.countDocuments({}),


    ]);





    res.json({


      success: true,


      data:    users,


      pagination: {


        total,


        page,


        limit,


        pages: Math.ceil(total / limit),


      },


    });


  } catch (error) {


    res.status(500).json({ error: 'Erreur lors du chargement des utilisateurs' });


  }


});





// â”€â”€â”€ Bloquer / DÃ©bloquer un utilisateur â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.put('/users/:id/toggle-block', protect, admin, async (req, res) => {


  try {


    const targetUser = await User.findById(req.params.id);


    if (!targetUser) {


      return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©' });


    }


    if (targetUser._id.toString() === req.user.id) {


      return res.status(400).json({ success: false, message: 'Vous ne pouvez pas bloquer votre propre compte.' });


    }


    if ((targetUser.role || '').toLowerCase() === 'admin') {


      return res.status(400).json({ success: false, message: 'Impossible de bloquer un compte administrateur.' });


    }


    targetUser.isActive = !targetUser.isActive;


    await targetUser.save();


    console.log(`ðŸ”’ Compte ${targetUser.email} ${targetUser.isActive ? 'DÃ‰BLOQUÃ‰' : 'BLOQUÃ‰'} par ${req.user.email}`);


    res.json({


      success:  true,


      isActive: targetUser.isActive,


      message:  targetUser.isActive ? 'Compte dÃ©bloquÃ© avec succÃ¨s.' : 'Compte bloquÃ© avec succÃ¨s.',


    });


  } catch (error) {


    console.error('Erreur toggle-block:', error);


    res.status(500).json({ success: false, message: 'Erreur lors du changement de statut du compte.' });


  }


});





// â”€â”€â”€ Autoriser / Retirer l'accÃ¨s maintenance â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.put('/users/:id/maintenance-access', protect, admin, async (req, res) => {


  try {


    const targetUser = await User.findById(req.params.id);


    if (!targetUser) {


      return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©' });


    }


    targetUser.isMaintenanceAllowed = !targetUser.isMaintenanceAllowed;


    await targetUser.save();


    console.log(`ðŸ› ï¸ AccÃ¨s maintenance pour ${targetUser.email} : ${targetUser.isMaintenanceAllowed ? 'AUTORISÃ‰' : 'RETIRÃ‰'}`);


    res.json({


      success:              true,


      isMaintenanceAllowed: targetUser.isMaintenanceAllowed,


      message: targetUser.isMaintenanceAllowed


        ? 'Client autorisÃ© Ã  accÃ©der au site pendant la maintenance.'


        : "AccÃ¨s maintenance retirÃ© pour ce client.",


    });


  } catch (error) {


    console.error('Erreur maintenance-access:', error);


    res.status(500).json({ success: false, message: "Erreur lors du changement d'accÃ¨s maintenance." });


  }


});





// â”€â”€â”€ Recharge de balance â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


// F30 fix : plafond, idempotence, journal des mouvements


const RECHARGE_MAX = Number(process.env.RECHARGE_MAX_GNF) || 10_000_000;





router.post('/recharge-balance', protect, admin, async (req, res) => {


  try {


    const { email, amount, idempotencyKey } = req.body;


    if (!email || !amount) {


      return res.status(400).json({ error: 'Email et montant sont requis' });
    }

    // Validation du type email — protection contre injection NoSQL ($ne, $gt, etc.)
    if (typeof email !== 'string' || !email.includes('@')) {


      return res.status(400).json({ error: 'Email invalide.' });


    }


    const parsedAmount = Number(amount);


    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {


      return res.status(400).json({ error: 'Le montant doit Ãªtre un nombre positif fini' });


    }


    if (parsedAmount > RECHARGE_MAX) {


      return res.status(400).json({ error: `Le montant dÃ©passe le plafond autorisÃ© (${new Intl.NumberFormat('fr-FR').format(RECHARGE_MAX)} FG)` });


    }





    // F30 fix : idempotence â€” rejeter silencieusement si dÃ©jÃ  traitÃ©e


    if (idempotencyKey) {


      const existing = await BalanceMovement.findOne({ idempotencyKey });


      if (existing) {


        return res.status(200).json({ success: true, message: 'DÃ©jÃ  traitÃ©e', duplicate: true, newBalance: null });


      }


    }





    const user = await User.findOne({ email: email.trim().toLowerCase() });


    if (!user) {


      return res.status(404).json({ error: "Cet email n'existe pas" });


    }





    const validRoles = ['client', 'admin', 'utilisateur-employer'];


    const updateOp = { $inc: { balance: parsedAmount } };


    if (!validRoles.includes(user.role)) {


      console.warn(`[AUDIT] RÃ´le invalide "${user.role}" corrigÃ© â†’ "client" pour ${user.email}`);


      updateOp.$set = { role: 'client' };


    }





    const balanceBefore = user.balance || 0;


    const updatedUser = await User.findByIdAndUpdate(user._id, updateOp, { new: true });





    // F30 fix : Ã©criture du journal


    await BalanceMovement.create({


      userId:        user._id,


      adminId:       req.user.id || req.user._id,


      type:          'recharge',


      amount:        parsedAmount,


      balanceBefore,


      balanceAfter:  updatedUser.balance,


      idempotencyKey: idempotencyKey || undefined,


    }).catch(err => console.warn('[AUDIT] Journal non Ã©crit:', err.message));





    await createNotification({


      userId:  updatedUser._id,


      title:   'ðŸ’° Solde rechargÃ©',


      message: `Votre solde a Ã©tÃ© rechargÃ© de ${new Intl.NumberFormat('fr-FR').format(parsedAmount)} FG. Nouveau solde : ${new Intl.NumberFormat('fr-FR').format(updatedUser.balance)} FG.`,


      type:    'success',


    });





    console.log(`âœ… Recharge rÃ©ussie: ${email} +${parsedAmount} FG â†’ nouveau solde: ${updatedUser.balance} FG`);

    // Email de confirmation de recharge admin — non bloquant
    sendAdminRecharge(updatedUser, parsedAmount, updatedUser.balance).catch(() => {});

    res.status(200).json({ success: true, message: 'Balance rechargée avec succès', newBalance: updatedUser.balance });


  } catch (error) {


    console.error('âŒ Erreur recharge-balance:', error.message);


    res.status(500).json({ error: 'Erreur lors de la recharge de la balance' });


  }


});





// â”€â”€â”€ Gestion des rÃ´les et employÃ©s â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.post('/change-role', protect, admin, changeUserRole);


router.get('/employees',    protect, admin, getAllEmployees);





// ─── Upload image service → Cloudinary ──────────────────────────────────────
router.post('/services/upload-image', protect, admin, uploadMem.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Aucune image fournie.' });
    if (!process.env.CLOUDINARY_CLOUD_NAME) {
      return res.status(503).json({ success: false, message: 'Cloudinary non configuré sur le serveur.' });
    }
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader.upload_stream(
        { folder: 'mobileunlockstore/services', resource_type: 'image' },
        (err, r) => (err ? reject(err) : resolve(r))
      ).end(req.file.buffer);
    });
    res.json({ success: true, url: result.secure_url });
  } catch (err) {
    console.error('[Upload] Cloudinary error:', err.message, err.http_code || '');
    res.status(500).json({ success: false, message: err.message || 'Erreur lors du téléchargement de l\'image.' });
  }
});

// â”€â”€â”€ Services â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/services', protect, admin, async (req, res) => {


  try {


    const services = await Service.find({});


    res.json(services);


  } catch (error) {


    res.status(500).json({ error: 'Erreur lors du chargement des services' });


  }


});





router.get('/services/:id', protect, admin, async (req, res) => {


  try {


    const service = await Service.findById(req.params.id);


    if (!service) return res.status(404).json({ error: 'Service non trouvÃ©' });


    res.json(service);


  } catch (error) {


    res.status(500).json({ error: 'Erreur lors du chargement du service' });


  }


});





// âœ… CORRIGÃ‰ : minQuantity et maxQuantity ajoutÃ©s


router.post('/services', protect, admin, async (req, res) => {


  try {


    const {


      name, description, price, category, deliveryTime,


      imageUrl, instructions, active, fieldsRequired, metadata,


      minQuantity, maxQuantity,


    } = req.body;





    const service = await Service.create({


      name, description, price, category, deliveryTime,


      imageUrl, instructions, active, fieldsRequired, metadata,


      minQuantity: category === 'Credit' ? (Number(minQuantity) || 10) : 1,


      maxQuantity: category === 'Credit' ? (Number(maxQuantity) || 100) : 0,


    });





    res.status(201).json(service);


  } catch (error) {


    console.error('Erreur crÃ©ation service:', error);


    res.status(500).json({ error: 'Erreur lors de la crÃ©ation du service' });


  }


});





// âœ… CORRIGÃ‰ : minQuantity et maxQuantity ajoutÃ©s


router.put('/services/:id', protect, admin, async (req, res) => {


  try {


    const {


      name, description, price, category, deliveryTime,


      imageUrl, instructions, active, fieldsRequired, metadata,


      minQuantity, maxQuantity,


    } = req.body;





    const updateData = {};


    if (name !== undefined)           updateData.name = name;


    if (description !== undefined)    updateData.description = description;


    if (price !== undefined)          updateData.price = price;


    if (category !== undefined)       updateData.category = category;


    if (deliveryTime !== undefined)   updateData.deliveryTime = deliveryTime;


    if (imageUrl !== undefined)       updateData.imageUrl = imageUrl;


    if (instructions !== undefined)   updateData.instructions = instructions;


    if (active !== undefined)         updateData.active = active;


    if (fieldsRequired !== undefined) updateData.fieldsRequired = fieldsRequired;


    if (metadata !== undefined)       updateData.metadata = metadata;


    // âœ… Stocker directement dans le modÃ¨le Service


    if (minQuantity !== undefined)    updateData.minQuantity = Number(minQuantity) || 1;


    if (maxQuantity !== undefined)    updateData.maxQuantity = Number(maxQuantity) || 0;





    const service = await Service.findByIdAndUpdate(


      req.params.id,


      { $set: updateData },


      { new: true, runValidators: true }


    );


    if (!service) return res.status(404).json({ error: 'Service non trouvÃ©' });


    res.json(service);


  } catch (error) {


    console.error('Erreur mise Ã  jour service:', error);


    res.status(500).json({ error: 'Erreur lors de la mise Ã  jour du service' });


  }


});





router.delete('/services/:id', protect, admin, async (req, res) => {


  try {


    await Service.findByIdAndDelete(req.params.id);


    res.json({ message: 'Service supprimÃ©' });


  } catch (error) {


    res.status(500).json({ error: 'Erreur lors de la suppression du service' });


  }


});





router.patch('/services/:id/toggle', protect, admin, async (req, res) => {


  try {


    const { active } = req.body;


    const service = await Service.findByIdAndUpdate(req.params.id, { active }, { new: true });


    if (!service) return res.status(404).json({ error: 'Service non trouvÃ©' });


    res.json(service);


  } catch (error) {


    res.status(500).json({ error: 'Erreur lors du changement de statut' });


  }


});





// DÃ©sactive en masse les services manuels sans aucun lien fournisseur actif.


router.post('/services/deactivate-unlinked', protect, admin, async (req, res) => {


  try {


    const ProviderService = require('../models/ProviderService');


    // IDs des services ayant au moins une association active avec un fournisseur


    const linked = await ProviderService.distinct('serviceId', { isActive: true });


    // Services actifs non prÃ©sents dans cette liste


    const result = await Service.updateMany(


      { _id: { $nin: linked }, active: true },


      { $set: { active: false } },


    );


    res.json({


      success: true,


      deactivated: result.modifiedCount,


      message: `${result.modifiedCount} service(s) dÃ©sactivÃ©(s).`,


    });


  } catch (error) {


    console.error('Erreur deactivate-unlinked:', error);


    res.status(500).json({ success: false, message: 'Erreur lors de la dÃ©sactivation en masse.' });


  }


});





// â”€â”€â”€ Commandes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/orders', protect, admin, async (req, res) => {


  try {


    const page  = Math.max(1, parseInt(req.query.page)  || 1);


    const limit = Math.min(100, parseInt(req.query.limit) || 20);


    const skip  = (page - 1) * limit;





    const [orders, total] = await Promise.all([


      Order.find({})


        .populate('userId',    'name email role balance isActive employeeCode createdAt')


        .populate('serviceId', 'name category price')


        .sort({ createdAt: -1 })


        .skip(skip)


        .limit(limit)


        .lean(),


      Order.countDocuments({}),


    ]);





    res.json({


      success: true,


      count:   orders.length,


      data:    orders,


      pagination: {


        total,


        page,


        limit,


        pages: Math.ceil(total / limit),


      },


    });


  } catch (error) {


    console.error('Erreur chargement commandes:', error);


    res.status(500).json({ success: false, message: 'Erreur lors du chargement des commandes' });


  }


});





router.put('/orders/:id/status', protect, admin, async (req, res) => {


  try {


    const { status } = req.body;


    if (!status) {


      return res.status(400).json({ success: false, message: 'Statut requis' });


    }





    // F28 fix : vÃ©rifier la transition via la machine d'Ã©tats avant toute Ã©criture


    const current = await Order.findById(req.params.id).select('status').lean();


    if (!current) return res.status(404).json({ success: false, message: 'Commande non trouvÃ©e' });





    const allowed = ALLOWED_TRANSITIONS[current.status];


    if (!allowed) {


      return res.status(400).json({ success: false, message: `Statut source inconnu : "${current.status}"` });


    }


    if (!allowed.includes(status)) {


      return res.status(409).json({


        success: false,


        message: `Transition interdite : "${current.status}" â†’ "${status}". Transitions autorisÃ©es : ${allowed.join(', ') || 'aucune'}.`,


      });


    }





    if (status === 'Annulé') {


      // Annulation atomique au niveau document


      const cancelled = await Order.findOneAndUpdate(


        { _id: req.params.id, status: current.status },


        { $set: { status: 'Annulé' } },


        { new: true }


      )


        .populate('userId',    'name email role balance isActive')


        .populate('serviceId', 'name category price');





      if (!cancelled) {


        return res.status(409).json({ success: false, message: 'Commande modifiÃ©e entre-temps â€” rÃ©essayez.' });


      }





      const refundAmount = cancelled.amount || cancelled.serviceDetails?.price || 0;


      const userId = cancelled.userId?._id || cancelled.userId;





      if (refundAmount > 0 && userId) {


        const userBefore = await User.findById(userId).select('balance').lean();


        const updatedUser = await User.findByIdAndUpdate(


          userId,


          { $inc: { balance: refundAmount } },


          { new: true }


        );


        if (updatedUser) {


          await BalanceMovement.create({


            userId,


            adminId:      req.user.id || req.user._id,


            type:         'refund_cancel',


            amount:       refundAmount,


            balanceBefore: userBefore?.balance || 0,


            balanceAfter:  updatedUser.balance,


            orderId:       cancelled._id,


          }).catch(() => {});





          await createNotification({


            userId,


            title:   'ðŸ’° Remboursement effectuÃ©',


            message: `Votre commande "${cancelled.serviceId?.name || cancelled.serviceDetails?.name || 'Service'}" a Ã©tÃ© annulÃ©e. ${new Intl.NumberFormat('fr-FR').format(refundAmount)} FG recrÃ©ditÃ©s sur votre solde.`,


            type:    'info',


          });


        }


      }





      return res.json({ success: true, data: cancelled });


    }





    const order = await Order.findOneAndUpdate(


      { _id: req.params.id, status: current.status },


      { $set: { status } },


      { new: true }


    )


      .populate('userId',    'name email role balance isActive employeeCode createdAt')


      .populate('serviceId',    'name category price licenseDuration')


      .populate('catalogItemId', 'name licenseDuration')


      .lean();





    if (!order) return res.status(409).json({ success: false, message: 'Commande modifiÃ©e entre la lecture et la mise Ã  jour â€” rÃ©essayez.' });





    if (order.userId?._id) {


      const statusMessages = {


        'En cours': { title: '⚙️ Commande en cours',  message: `Votre commande "${order.serviceId?.name || 'Service'}" est en cours de traitement.`,  type: 'info' },


        'Terminé':  { title: '✅ Commande terminée',   message: `Votre commande "${order.serviceId?.name || 'Service'}" a été complétée avec succès !`, type: 'success' },


      };


      const notif = statusMessages[status];


      if (notif) await createNotification({ userId: order.userId._id, ...notif });


    }








    // Création automatique de licence si le service ou l'item catalogue a une durée configurée


    if (status === 'Terminé') {


      let dur = null;


      let productName = order.serviceDetails?.name || 'Service';


      if (order.serviceId) {


        dur = order.serviceId.licenseDuration;


        productName = order.serviceId.name || productName;


      }


      if (!dur && order.catalogItemId) {


        dur = order.catalogItemId.licenseDuration;


        productName = order.catalogItemId.name || productName;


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


        const userId = order.userId?._id || order.userId;


        await License.create({


          user:        userId,


          orderId:     order._id,


          productName,


          key:         extractLicenseKey(order.deliveryData) || crypto.randomBytes(16).toString('hex'),


          activatedAt,


          expiryDate,


        }).catch(err => { if (err.code !== 11000) console.error('[License] create failed (adminRoutes):', err.message); });


      }


    }





    res.json({ success: true, data: order });


  } catch (error) {


    console.error('Erreur mise Ã  jour statut:', error);


    res.status(500).json({ success: false, message: 'Erreur lors de la mise Ã  jour du statut' });


  }


});





// â”€â”€â”€ Tickets â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/tickets', protect, admin, async (req, res) => {


  try {


    const tickets = await Ticket.find({}).populate('userId', 'name email');


    res.json({ success: true, data: tickets });


  } catch (error) {


    res.status(500).json({ success: false, message: 'Erreur lors du chargement des tickets' });


  }


});





// â”€â”€â”€ Paiements â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/payments', protect, admin, async (req, res) => {


  try {


    const payments = await Payment.find({}).populate('userId', 'name email');


    res.json({ success: true, data: payments });


  } catch (error) {


    res.status(500).json({ success: false, message: 'Erreur lors du chargement des paiements' });


  }


});





// â”€â”€â”€ Licences â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/licenses', protect, admin, async (req, res) => {


  try {


    const licenses = await License.find({}).populate('userId', 'name email');


    res.json({ success: true, data: licenses });


  } catch (error) {


    res.status(500).json({ success: false, message: 'Erreur lors du chargement des licences' });


  }


});





// â”€â”€â”€ Statistiques du dashboard â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/dashboard-stats', protect, admin, async (req, res) => {


  try {


    const now          = new Date();


    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);


    const last30Days   = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);





    // Toutes les stats via aggregations MongoDB â€” aucune donnÃ©e chargÃ©e en mÃ©moire Node


    const [countByStatus, revenueAgg, ordersThisMonth, salesLast30Days, newUsers, totalClientBalance, providers] = await Promise.all([


      Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),


      Order.aggregate([


        { $match: { status: 'Terminé' } },


        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', { $ifNull: ['$serviceDetails.price', 0] }] } } } },


      ]),


      Order.countDocuments({ createdAt: { $gte: startOfMonth } }),


      Order.aggregate([


        { $match: { status: 'Terminé', createdAt: { $gte: last30Days } } },


        { $group: {


          _id:   { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },


          sales: { $sum: { $ifNull: ['$amount', 0] } },


        }},


        { $sort: { _id: 1 } },


        { $project: { _id: 0, date: '$_id', sales: 1 } },


      ]),


      User.countDocuments({ createdAt: { $gte: startOfMonth } }),


      User.aggregate([{ $group: { _id: null, total: { $sum: '$balance' } } }]).then(r => r[0]?.total || 0),


      require('../models/Provider').find({}).select('name slug isActive automationEnabled capabilities').lean(),


    ]);





    const countMap   = Object.fromEntries(countByStatus.map(c => [c._id, c.count]));


    const total      = Object.values(countMap).reduce((s, v) => s + v, 0);


    const completed  = countMap['Terminé']  || 0;


    const inProgress = countMap['En cours'] || 0;


    const revenue    = revenueAgg[0]?.total || 0;





    const providerBalances = providers.map(p => ({


      _id:               p._id,


      name:              p.name,


      slug:              p.slug,


      isActive:          p.isActive,


      automationEnabled: p.automationEnabled,


      balance:           p.capabilities?.balance ?? null,


      currency:          p.capabilities?.currency ?? null,


    }));





    res.json({


      success: true,


      data: { total, completed, inProgress, revenue, ordersThisMonth, newUsers, salesLast30Days, totalClientBalance, providerBalances },


    });


  } catch (err) {


    console.error('Erreur stats dashboard:', err);


    res.status(500).json({ success: false, message: 'Erreur lors du calcul des statistiques' });


  }


});





// â”€â”€â”€ Remboursement Niveau 2 (litige technique) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.post('/refund', protect, admin, async (req, res) => {


  try {


    const { orderId, refundReason } = req.body;


    if (!orderId) {


      return res.status(400).json({ success: false, message: 'ID de commande requis' });


    }





    // VÃ©rification prÃ©alable


    const orderCheck = await Order.findById(orderId).select('status amount serviceDetails userId').lean();


    if (!orderCheck) return res.status(404).json({ success: false, message: 'Commande non trouvÃ©e' });


    if (orderCheck.status === 'Remboursé') {


      return res.status(409).json({ success: false, message: 'Cette commande a dÃ©jÃ  Ã©tÃ© remboursÃ©e' });


    }


    if (orderCheck.status !== 'Terminé') {


      return res.status(400).json({ success: false, message: "Seules les commandes terminées peuvent faire l'objet d'un remboursement de litige" });


    }





    const refundAmount = orderCheck.amount || orderCheck.serviceDetails?.price || 0;


    if (refundAmount <= 0) {


      return res.status(400).json({ success: false, message: 'Montant de remboursement invalide' });


    }





    // Marquer la commande remboursÃ©e (atomique au niveau document)


    const refunded = await Order.findOneAndUpdate(


      { _id: orderId, status: 'Terminé' },


      {


        $set: {


          status:       'Remboursé',


          refundReason: refundReason || 'Litige technique â€” service non rendu',


          refundedAt:   new Date(),


          refundedBy:   req.user.id || req.user._id,


        },


      },


      { new: false }


    );


    if (!refunded) {


      return res.status(409).json({ success: false, message: 'Statut de la commande modifiÃ© entre-temps â€” rÃ©essayez.' });


    }





    // CrÃ©diter le client â€” si Ã©chec, annuler le statut Remboursé


    const userBefore    = await User.findById(orderCheck.userId).select('balance').lean();


    const updatedClient = await User.findByIdAndUpdate(


      orderCheck.userId,


      { $inc: { balance: refundAmount } },


      { new: true }


    );


    if (!updatedClient) {


      await Order.findByIdAndUpdate(orderId, { $set: { status: 'Terminé', refundReason: null, refundedAt: null, refundedBy: null } }).catch(() => {});


      return res.status(404).json({ success: false, message: 'Client non trouvÃ©' });


    }





    await BalanceMovement.create({


      userId:       orderCheck.userId,


      adminId:      req.user.id || req.user._id,


      type:         'refund_dispute',


      amount:       refundAmount,


      balanceBefore: userBefore?.balance || 0,


      balanceAfter:  updatedClient.balance,


      orderId,


      note:         refundReason || 'Litige technique â€” service non rendu',


    }).catch(() => {});





    await createNotification({


      userId:  updatedClient._id,


      title:   'ðŸ’° Remboursement de litige effectuÃ©',


      message: `Suite Ã  votre litige, votre commande "${orderCheck.serviceDetails?.name || 'Service'}" a Ã©tÃ© remboursÃ©e. ${new Intl.NumberFormat('fr-FR').format(refundAmount)} FG recrÃ©ditÃ©s sur votre solde.`,


      type:    'success',


    });





    res.status(200).json({


      success:    true,


      message:    'Remboursement effectuÃ© avec succÃ¨s',


      newBalance: updatedClient.balance,


    });


  } catch (error) {


    console.error('âŒ Erreur remboursement N2:', error.message);


    res.status(500).json({ success: false, message: 'Erreur lors du remboursement' });


  }


});





// â”€â”€â”€ Recherche commandes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/orders/by-email/:email', protect, admin, async (req, res) => {


  try {


    const escapeRE = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');


    const users = await User.find({ email: { $regex: escapeRE(req.params.email), $options: 'i' } }).select('_id');


    if (!users.length) return res.json({ success: true, data: [] });


    const userIds = users.map(u => u._id);


    const orders = await Order.find({ userId: { $in: userIds } })


      .populate('userId',    'name email role balance')


      .populate('serviceId', 'name category price')


      .sort({ createdAt: -1 })


      .lean();


    res.json({ success: true, data: orders });


  } catch (error) {


    console.error('Erreur recherche par email:', error);


    res.status(500).json({ success: false, message: 'Erreur lors de la recherche' });


  }


});





router.get('/orders/transaction/:txId', protect, admin, async (req, res) => {


  try {


    const order = await Order.findOne({ transactionId: req.params.txId })


      .populate('userId',    'name email role balance')


      .populate('serviceId', 'name category price licenseDuration')


      .lean();


    if (!order) return res.status(404).json({ success: false, message: 'Commande non trouvÃ©e' });


    res.json({ success: true, data: order });


  } catch (error) {


    res.status(500).json({ success: false, message: 'Erreur lors de la recherche' });


  }


});





router.get('/orders/imei/:imei', protect, admin, async (req, res) => {


  try {


    const orders = await Order.find({ 'userSubmittedData.imei': req.params.imei })


      .populate('userId',    'name email role balance')


      .populate('serviceId', 'name category price')


      .sort({ createdAt: -1 })


      .lean();


    if (!orders.length) return res.status(404).json({ success: false, message: 'Aucune commande trouvÃ©e pour cet IMEI' });


    res.json({ success: true, data: orders.length === 1 ? orders[0] : orders });


  } catch (error) {


    res.status(500).json({ success: false, message: 'Erreur lors de la recherche' });


  }


});





router.get('/orders/code/:code', protect, admin, async (req, res) => {


  try {


    let order = null;


    if (/^[0-9a-fA-F]{24}$/.test(req.params.code)) {


      order = await Order.findById(req.params.code)


        .populate('userId',    'name email role balance')


        .populate('serviceId', 'name category price')


        .lean();


    }


    if (!order) {


      return res.status(404).json({ success: false, message: 'Commande non trouvÃ©e' });


    }


    res.json({ success: true, data: order });


  } catch (error) {


    res.status(500).json({ success: false, message: 'Erreur lors de la recherche' });


  }


});





// â”€â”€â”€ Analytics â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


router.get('/analytics', protect, admin, async (req, res) => {


  try {


    const now   = new Date();


    const day30 = new Date(now - 30 * 24 * 60 * 60 * 1000);


    const day7  = new Date(now - 7  * 24 * 60 * 60 * 1000);





    const [


      totalUsers, newUsersMonth, newUsersWeek,


      totalOrders, ordersMonth, ordersWeek,


      ordersByStatus, revenueMonth, revenueWeek,


      topServices, ordersByDay,


    ] = await Promise.all([


      User.countDocuments(),


      User.countDocuments({ createdAt: { $gte: day30 } }),


      User.countDocuments({ createdAt: { $gte: day7 } }),


      Order.countDocuments(),


      Order.countDocuments({ createdAt: { $gte: day30 } }),


      Order.countDocuments({ createdAt: { $gte: day7 } }),


      Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),


      Order.aggregate([


        { $match: { createdAt: { $gte: day30 }, status: { $in: ['Terminé', 'Remboursé'] } } },


        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', { $ifNull: ['$serviceDetails.price', 0] }] } } } },


      ]),


      Order.aggregate([


        { $match: { createdAt: { $gte: day7 }, status: { $in: ['Terminé', 'Remboursé'] } } },


        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', { $ifNull: ['$serviceDetails.price', 0] }] } } } },


      ]),


      Order.aggregate([


        { $match: { 'serviceDetails.name': { $exists: true } } },


        { $group: { _id: '$serviceDetails.name', count: { $sum: 1 } } },


        { $sort: { count: -1 } },


        { $limit: 5 },


      ]),


      Order.aggregate([


        { $match: { createdAt: { $gte: day30 } } },


        { $group: {


          _id:     { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },


          count:   { $sum: 1 },


          revenue: { $sum: { $ifNull: ['$amount', { $ifNull: ['$serviceDetails.price', 0] }] } },


        }},


        { $sort: { _id: 1 } },


      ]),


    ]);





    res.json({


      success: true,


      stats: {


        users:  { total: totalUsers, month: newUsersMonth, week: newUsersWeek },


        orders: {


          total: totalOrders, month: ordersMonth, week: ordersWeek,


          byStatus: ordersByStatus.reduce((acc, s) => { acc[s._id] = s.count; return acc; }, {}),


        },


        revenue: {


          month: revenueMonth[0]?.total || 0,


          week:  revenueWeek[0]?.total  || 0,


        },


        topServices,


        ordersByDay,


      },


    });


  } catch (err) {


    console.error('[ANALYTICS]', err.message);


    res.status(500).json({ success: false, message: 'Erreur serveur.' });


  }


});





module.exports = router;


