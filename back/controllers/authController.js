// back/controllers/authController.js
const User            = require('../models/User');
const { logActivity } = require('../utils/activityLogger');
const jwt      = require('jsonwebtoken');
const bcrypt   = require('bcrypt');
const crypto   = require('crypto');
const { generateSecret, generateURI, verify } = require('otplib');
const QRCode  = require('qrcode');
const { sendWelcome, sendEmailOTP, sendEmailVerification } = require('../utils/sendEmail');

const INACTIVITY_THRESHOLD_MS = 4 * 60 * 60 * 1000; // 4 heures
const EMAIL_OTP_TTL_MS        = 15 * 60 * 1000;      // 15 minutes
const EMAIL_VERIFY_TTL_MS     = 15 * 60 * 1000;      // 15 minutes

const hashOtp = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

// TolÃ©rance de 30s (Â±1 pas de temps) pour absorber le dÃ©calage d'horloge entre
// le serveur et l'appareil de l'utilisateur â€” Ã©quivalent Ã  l'ancien `window: 1`.
const TOTP_EPOCH_TOLERANCE = 30;

// â”€â”€â”€ GÃ©nÃ©rer le token JWT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const generateToken = (id, role, email, name, isMaintenanceAllowed) => {
  return jwt.sign(
    { id, _id: id, role, email, name, isMaintenanceAllowed },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
};

// â”€â”€â”€ REGISTER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const register = async (req, res) => {
  try {
    const { name, email, password, country = 'GN', language = 'fr', phone = '' } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Tous les champs sont requis.' });
    }
    if (password.length > 72) {
      return res.status(400).json({ message: 'Mot de passe trop long (72 caractÃ¨res maximum).' });
    }

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ message: 'Cet email est dÃ©jÃ  utilisÃ©.' });
    }

    // Si un compte vérifié existe déjà → refuser
    const existing = await User.findOne({ email }).select('+emailVerifyCode +emailVerifyExpires +password');
    if (existing && existing.isEmailVerified) {
      return res.status(400).json({ message: 'Cet email est déjà utilisé.' });
    }

    // Générer le code de vérification (6 chiffres, haché)
    const verifyCode    = String(Math.floor(100000 + Math.random() * 900000));
    const verifyHash    = hashOtp(verifyCode);
    const verifyExpires = new Date(Date.now() + EMAIL_VERIFY_TTL_MS);

    let user;
    if (existing && !existing.isEmailVerified) {
      existing.name    = name;
      existing.password = password;
      existing.country  = country;
      existing.language = language;
      existing.phone    = phone;
      existing.emailVerifyCode    = verifyHash;
      existing.emailVerifyExpires = verifyExpires;
      await existing.save();
      user = existing;
    } else {
      user = await User.create({
        name, email, password, role: 'client', country, language, phone,
        isEmailVerified: false,
        emailVerifyCode: verifyHash,
        emailVerifyExpires: verifyExpires,
      });
    }

    sendEmailVerification({ email, name, language }, verifyCode).catch(() => {});

    return res.status(202).json({ emailVerificationRequired: true, userId: user._id });
  } catch (error) {
    console.error('Erreur register:', error.message);
    res.status(500).json({ message: "Erreur lors de l'inscription." });
  }
};

// ─── VERIFY EMAIL — étape 2 : vérifier le code et activer le compte ──────────
const verifyEmail = async (req, res) => {
  try {
    const { userId, code } = req.body;
    if (!userId || !code) {
      return res.status(400).json({ message: 'userId et code requis.' });
    }

    const user = await User.findById(userId)
      .select('+emailVerifyCode +emailVerifyExpires +password');

    if (!user) return res.status(404).json({ message: 'Compte introuvable.' });

    if (user.isEmailVerified) {
      const token = generateToken(user._id, user.role, user.email, user.name, user.isMaintenanceAllowed);
      return res.status(200).json({ token, _id: user._id, name: user.name, email: user.email,
        role: user.role, balance: user.balance, language: user.language,
        isMaintenanceAllowed: user.isMaintenanceAllowed, twoFactorEnabled: user.twoFactorEnabled });
    }
    if (!user.emailVerifyCode || !user.emailVerifyExpires) {
      return res.status(400).json({ message: "Aucun code en attente. Recommencez l'inscription." });
    }
    if (new Date(user.emailVerifyExpires).getTime() < Date.now()) {
      return res.status(400).json({ message: 'Code expiré (15 min). Relancez la page pour en recevoir un nouveau.' });
    }
    if (hashOtp(code) !== user.emailVerifyCode) {
      return res.status(401).json({ message: 'Code incorrect.' });
    }

    await User.findByIdAndUpdate(user._id, {
      $set: { isEmailVerified: true, emailVerifyCode: null, emailVerifyExpires: null },
    });

    await logActivity({
      userId: user._id, userEmail: user.email, userName: user.name,
      action: 'REGISTER', category: 'auth',
      details: { country: user.country, language: user.language }, req, status: 'success',
    });

    sendWelcome({ email: user.email, name: user.name, language: user.language }).catch(() => {});

    const token = generateToken(user._id, user.role, user.email, user.name, user.isMaintenanceAllowed);
    return res.status(201).json({
      token,
      _id: user._id, name: user.name, email: user.email,
      role: user.role, balance: user.balance, language: user.language,
      country: user.country,
      isMaintenanceAllowed: user.isMaintenanceAllowed,
      twoFactorEnabled: user.twoFactorEnabled,
    });
  } catch (error) {
    console.error('Erreur verifyEmail:', error.message);
    res.status(500).json({ message: 'Erreur lors de la vérification.' });
  }
};

// B-1 fix : constantes de verrouillage
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS    = 15 * 60 * 1000; // 15 minutes

// â”€â”€â”€ LOGIN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const login = async (req, res) => {
  try {
    const { email, password, twoFactorCode, emailOtp } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email et mot de passe requis.' });
    }

    const user = await User.findOne({ email })
      .select('+password +twoFactorSecret +failedLoginAttempts +lockUntil +lastLoginAt +emailOtpCode +emailOtpExpires +emailVerifyCode');

    // B-1 fix : vÃ©rifier le verrouillage avant la comparaison mot de passe
    if (user && user.lockUntil && user.lockUntil > Date.now()) {
      const remaining = Math.ceil((user.lockUntil - Date.now()) / 60000);
      return res.status(423).json({
        message: `Compte temporairement verrouillÃ© aprÃ¨s trop d'Ã©checs. RÃ©essayez dans ${remaining} minute(s).`,
      });
    }

    const passwordMatches = user ? await user.matchPassword(password) : false;

    if (!passwordMatches) {
      if (user) {
        const attempts = (user.failedLoginAttempts || 0) + 1;
        const update = { failedLoginAttempts: attempts };
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          update.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        }
        await User.findByIdAndUpdate(user._id, { $set: update });
        await logActivity({
          userId: user._id, userEmail: user.email, userName: user.name,
          action: 'LOGIN_FAILED', category: 'auth',
          details: { attempts }, req, status: 'failure',
        });
      }
      return res.status(401).json({ message: 'Email ou mot de passe incorrect.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: "Votre compte est désactivé. Contactez l'administrateur." });
    }

    // Bloquer uniquement si un code de vérification est encore en attente
    // (comptes existants avant la feature : isEmailVerified=false mais emailVerifyCode=null → laisser passer)
    if (!user.isEmailVerified && user.emailVerifyCode) {
      return res.status(403).json({
        message: "Votre adresse email n'a pas encore ete verifiee. Verifiez vos emails et completez votre inscription.",
        emailNotVerified: true,
      });
    }

    // ── Email OTP après 4h d'inactivité ──────────────────────────────────────
    const needsEmailOtp = user.lastLoginAt &&
      (Date.now() - new Date(user.lastLoginAt).getTime()) > INACTIVITY_THRESHOLD_MS;

    if (needsEmailOtp) {
      if (!emailOtp) {
        const otpCode = String(Math.floor(100000 + Math.random() * 900000));
        await User.findByIdAndUpdate(user._id, {
          $set: {
            emailOtpCode:    hashOtp(otpCode),
            emailOtpExpires: new Date(Date.now() + EMAIL_OTP_TTL_MS),
          },
        });
        await sendEmailOTP({ email: user.email, name: user.name, language: user.language }, otpCode);
        return res.status(202).json({ emailOtpRequired: true });
      }

      if (!user.emailOtpCode || !user.emailOtpExpires) {
        return res.status(400).json({ message: 'Aucun code OTP en attente. Reconnectez-vous.' });
      }
      if (new Date(user.emailOtpExpires).getTime() < Date.now()) {
        return res.status(400).json({ message: 'Code OTP expiré. Reconnectez-vous pour en recevoir un nouveau.' });
      }
      if (hashOtp(emailOtp) !== user.emailOtpCode) {
        return res.status(401).json({ message: 'Code OTP invalide.' });
      }
      await User.findByIdAndUpdate(user._id, {
        $set: { emailOtpCode: null, emailOtpExpires: null },
      });
    }

    // ── 2ème facteur ─────────────────────────────────────────────────────────
    const isAdmin = user.role === 'admin';

    // Admin : email OTP obligatoire à chaque connexion (remplace TOTP)
    if (isAdmin) {
      if (!emailOtp) {
        const otpCode = String(Math.floor(100000 + Math.random() * 900000));
        await User.findByIdAndUpdate(user._id, {
          $set: {
            emailOtpCode:    hashOtp(otpCode),
            emailOtpExpires: new Date(Date.now() + EMAIL_OTP_TTL_MS),
          },
        });
        await sendEmailOTP({ email: user.email, name: user.name, language: user.language }, otpCode);
        return res.status(202).json({ emailOtpRequired: true });
      }

      // Vérifier l'OTP admin
      if (!user.emailOtpCode || !user.emailOtpExpires) {
        return res.status(400).json({ message: 'Aucun code en attente. Reconnectez-vous.' });
      }
      if (new Date(user.emailOtpExpires).getTime() < Date.now()) {
        return res.status(400).json({ message: 'Code expire. Reconnectez-vous pour en recevoir un nouveau.' });
      }
      if (hashOtp(String(emailOtp)) !== user.emailOtpCode) {
        const attempts = (user.failedLoginAttempts || 0) + 1;
        const update   = { failedLoginAttempts: attempts };
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          update.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        }
        await User.findByIdAndUpdate(user._id, { $set: update });
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          return res.status(423).json({
            message: 'Compte administrateur verrouille. Reessayez dans 15 minutes.',
          });
        }
        const remaining = MAX_FAILED_ATTEMPTS - attempts;
        return res.status(401).json({
          message: 'Code incorrect. ' + remaining + ' tentative(s) restante(s) avant verrouillage.',
        });
      }
      // OTP valide → effacer
      await User.findByIdAndUpdate(user._id, {
        $set: { emailOtpCode: null, emailOtpExpires: null },
      });
    }

    // Clients : TOTP si activé (optionnel)
    if (!isAdmin && user.twoFactorEnabled) {
      if (!twoFactorCode) {
        return res.status(202).json({ twoFactorRequired: true });
      }
      const { valid } = await verify({
        token:          twoFactorCode,
        secret:         user.twoFactorSecret,
        epochTolerance: TOTP_EPOCH_TOLERANCE,
      });
      if (!valid) {
        return res.status(401).json({ message: 'Code 2FA invalide ou expiré.' });
      }
    }

    // Mettre à jour lastLoginAt + réinitialiser le compteur d'échecs
    {
      const upd = { lastLoginAt: new Date() };
      if ((user.failedLoginAttempts || 0) > 0 || user.lockUntil) {
        upd.failedLoginAttempts = 0;
        upd.lockUntil = null;
      }
      await User.findByIdAndUpdate(user._id, { $set: upd });
    }

    const token = generateToken(user._id, user.role, user.email, user.name, user.isMaintenanceAllowed);

    await logActivity({
      userId: user._id, userEmail: user.email, userName: user.name,
      action: 'LOGIN', category: 'auth',
      details: { role: user.role }, req, status: 'success',
    });

    if (process.env.NODE_ENV !== 'production') console.log(`âœ… Login: ${user.email} (${user.role})`);

    res.json({
      token,
      _id:                  user._id,
      name:                 user.name,
      email:                user.email,
      role:                 user.role,
      balance:              user.balance,
      country:              user.country,
      language:             user.language,
      isMaintenanceAllowed: user.isMaintenanceAllowed,
      twoFactorEnabled:     user.twoFactorEnabled,
    });
  } catch (error) {
    console.error('Erreur login:', error.message);
    res.status(500).json({ message: 'Erreur lors de la connexion.' });
  }
};

// â”€â”€â”€ GET PROFILE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id || req.user._id)
      .select('name email role balance isActive isMaintenanceAllowed twoFactorEnabled createdAt');

    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©' });

    res.json({ success: true, user });
  } catch (error) {
    console.error('Erreur getProfile:', error.message);
    res.status(500).json({ success: false, message: 'Erreur profil' });
  }
};

// â”€â”€â”€ 2FA : GÃ‰NÃ‰RER LE SECRET + QR CODE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const setup2FA = async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const user   = await User.findById(userId).select('+twoFactorSecret');

    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©' });
    if (user.twoFactorEnabled) {
      return res.status(400).json({ success: false, message: '2FA dÃ©jÃ  activÃ© sur ce compte.' });
    }

    // GÃ©nÃ©rer un secret base32 compatible Google Authenticator
    const secret  = generateSecret();
    const otpauth = generateURI({ issuer: process.env.APP_NAME || 'MobileUnlockStore', label: user.email, secret });

    // Sauvegarder le secret (non encore activÃ©)
    user.twoFactorSecret  = secret;
    user.twoFactorEnabled = false;
    await user.save();

    // GÃ©nÃ©rer le QR code en base64
    const qrCodeDataURL = await QRCode.toDataURL(otpauth);

    res.json({
      success: true,
      qrCode:  qrCodeDataURL,
      secret,  // affichÃ© pour saisie manuelle si le QR ne fonctionne pas
    });
  } catch (error) {
    console.error('Erreur setup2FA:', error.message);
    res.status(500).json({ success: false, message: 'Erreur lors de la configuration 2FA.' });
  }
};

// â”€â”€â”€ 2FA : ACTIVER (aprÃ¨s scan du QR code) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const enable2FA = async (req, res) => {
  try {
    const { code } = req.body;
    const userId   = req.user.id || req.user._id;

    if (!code) return res.status(400).json({ success: false, message: 'Code requis.' });

    const user = await User.findById(userId).select('+twoFactorSecret');
    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©' });
    if (!user.twoFactorSecret) {
      return res.status(400).json({ success: false, message: 'Lancez d\'abord la configuration 2FA.' });
    }

    const { valid } = await verify({
      token:          String(code),
      secret:         user.twoFactorSecret,
      epochTolerance: TOTP_EPOCH_TOLERANCE,
    });

    if (!valid) {
      return res.status(400).json({ success: false, message: 'Code invalide. Verifiez votre application.' });
    }

    user.twoFactorEnabled = true;
    await user.save();

    console.log(`ðŸ” 2FA activÃ© pour ${user.email}`);

    res.json({ success: true, message: '2FA activÃ© avec succÃ¨s.' });
  } catch (error) {
    console.error('Erreur enable2FA:', error.message);
    res.status(500).json({ success: false, message: 'Erreur lors de l\'activation 2FA.' });
  }
};

// â”€â”€â”€ 2FA : DÃ‰SACTIVER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const disable2FA = async (req, res) => {
  try {
    const { code } = req.body;
    const userId   = req.user.id || req.user._id;

    if (!code) return res.status(400).json({ success: false, message: 'Code requis pour dÃ©sactiver le 2FA.' });

    const user = await User.findById(userId).select('+twoFactorSecret');
    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©' });

    const { valid } = await verify({
      token:          String(code),
      secret:         user.twoFactorSecret,
      epochTolerance: TOTP_EPOCH_TOLERANCE,
    });

    if (!valid) {
      return res.status(400).json({ success: false, message: 'Code invalide.' });
    }

    user.twoFactorEnabled = false;
    user.twoFactorSecret  = undefined;
    await user.save();

    console.log(`ðŸ”“ 2FA dÃ©sactivÃ© pour ${user.email}`);

    res.json({ success: true, message: '2FA dÃ©sactivÃ©.' });
  } catch (error) {
    console.error('Erreur disable2FA:', error.message);
    res.status(500).json({ success: false, message: 'Erreur lors de la dÃ©sactivation 2FA.' });
  }
};

// â”€â”€â”€ METTRE Ã€ JOUR LE PROFIL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const updateProfile = async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const { name, phone, country, language } = req.body;

    const allowed = {};
    if (name     !== undefined) allowed.name     = name.trim();
    if (phone    !== undefined) allowed.phone    = phone.trim();
    if (country  !== undefined) allowed.country  = country.slice(0, 2).toUpperCase();
    if (language !== undefined && ['fr', 'en'].includes(language)) allowed.language = language;

    const user = await User.findByIdAndUpdate(userId, allowed, { new: true, runValidators: true })
      .select('name email phone country language balance role');

    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©.' });

    await logActivity({
      userId: user._id, userEmail: user.email, userName: user.name,
      action: 'UPDATE_PROFILE', category: 'account',
      details: allowed, req, status: 'success',
    });

    res.json({ success: true, user });
  } catch (error) {
    console.error('Erreur updateProfile:', error.message);
    res.status(500).json({ success: false, message: 'Erreur lors de la mise Ã  jour du profil.' });
  }
};

// â”€â”€â”€ CHANGER LE MOT DE PASSE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const changePassword = async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Mot de passe actuel et nouveau requis.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Le nouveau mot de passe doit faire au moins 6 caractÃ¨res.' });
    }
    if (newPassword.length > 72) {
      return res.status(400).json({ success: false, message: 'Le nouveau mot de passe ne peut pas dÃ©passer 72 caractÃ¨res.' });
    }

    const user = await User.findById(userId).select('+password');
    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvÃ©.' });

    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match) {
      await logActivity({
        userId: user._id, userEmail: user.email, userName: user.name,
        action: 'CHANGE_PASSWORD_FAILED', category: 'account',
        details: {}, req, status: 'failure',
      });
      return res.status(400).json({ success: false, message: 'Mot de passe actuel incorrect.' });
    }

    user.password = newPassword;
    await user.save();

    await logActivity({
      userId: user._id, userEmail: user.email, userName: user.name,
      action: 'CHANGE_PASSWORD', category: 'account',
      details: {}, req, status: 'success',
    });

    res.json({ success: true, message: 'Mot de passe mis Ã  jour.' });
  } catch (error) {
    console.error('Erreur changePassword:', error.message);
    res.status(500).json({ success: false, message: 'Erreur lors du changement de mot de passe.' });
  }
};

module.exports = { register, verifyEmail, login, getProfile, updateProfile, changePassword, setup2FA, enable2FA, disable2FA };
