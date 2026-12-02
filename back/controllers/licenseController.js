// back/controllers/licenseController.js
const License = require('../models/License');
const Order   = require('../models/Order');

/**
 * @desc    Récupérer les licences de l'utilisateur connecté
 * @route   GET /api/licenses/my-licenses
 * @access  Private
 */
exports.getMyLicenses = async (req, res) => {
  try {
    const licenses = await License.find({ user: req.user._id }).sort({ expiryDate: 1 });
    res.json(licenses);
  } catch (error) {
    res.status(500).json({ message: 'Erreur lors de la récupération des licences.' });
  }
};

/**
 * @desc    Résultats unifiés : licences + commandes avec données de retour
 * @route   GET /api/licenses/my-results
 * @access  Private
 */
exports.getMyResults = async (req, res) => {
  try {
    const userId = req.user._id;

    // 1. Toutes les licences de l'utilisateur
    const licenses = await License.find({ user: userId }).sort({ activatedAt: -1 }).lean();
    const licenseOrderIds = new Set(licenses.map(l => l.orderId?.toString()).filter(Boolean));

    // 2. Commandes terminées avec données de retour (deliveryData non vide ou providerReplay)
    const orders = await Order.find({ userId, status: 'Terminé' })
      .populate('serviceId', 'name')
      .sort({ createdAt: -1 })
      .lean();

    const orderItems = orders
      .filter(o => {
        // exclure si une licence existe déjà pour cette commande
        if (licenseOrderIds.has(o._id.toString())) return false;
        // garder si deliveryData non vide ou providerReplay présent
        const dd = o.deliveryData || {};
        return Object.keys(dd).length > 0 || !!o.providerReplay;
      })
      .map(o => {
        const dd = o.deliveryData || {};
        // Inclure providerReplay comme champ supplémentaire si présent
        const fields = { ...dd };
        if (o.providerReplay && !fields.unlockCode) {
          fields.unlockCode = o.providerReplay;
        }
        return {
          _id:         o._id,
          isOrderResult: true,
          productName: o.serviceId?.name || o.serviceDetails?.name || 'Service',
          deliveryData: fields,
          activatedAt: o.completedAt || o.updatedAt,
          expiryDate:  null,
          orderId:     o._id,
          createdAt:   o.createdAt,
        };
      });

    // 3. Licences formatées de manière uniforme
    const licenseItems = licenses.map(l => ({
      _id:           l._id,
      isOrderResult: false,
      productName:   l.productName,
      deliveryData:  { key: l.key },
      activatedAt:   l.activatedAt,
      expiryDate:    l.expiryDate,
      orderId:       l.orderId,
      createdAt:     l.createdAt,
    }));

    // 4. Tri par date décroissante
    const all = [...licenseItems, ...orderItems].sort(
      (a, b) => new Date(b.activatedAt || b.createdAt || 0) - new Date(a.activatedAt || a.createdAt || 0)
    );

    res.json(all);
  } catch (error) {
    res.status(500).json({ message: 'Erreur lors de la récupération des résultats.' });
  }
};
