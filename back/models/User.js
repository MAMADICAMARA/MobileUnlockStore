// back/models/User.js
const mongoose = require('mongoose');
const bcrypt   = require('bcrypt');

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Le nom est requis'],
    trim: true,
    maxlength: [100, 'Le nom ne peut dépasser 100 caractères'],
  },
  email: {
    type: String,
    required: [true, 'L\'email est requis'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/.+\@.+\..+/, 'Veuillez entrer un email valide'],
  },
  password: {
    type: String,
    required: [true, 'Le mot de passe est requis'],
    minlength: 6,
    select: false,
  },
  role: {
    type: String,
    enum: ['client', 'admin', 'utilisateur-employer'],
    default: 'client',
  },
  employeeCode: {
    type: String,
    unique: true,
    sparse: true,
  },
  balance: {
    type: Number,
    default: 0,
    min: [0, 'Le solde ne peut pas être négatif'],
  },
  // Augmente à chaque changement de mot de passe : les jetons émis avant sont refusés (utils/session.js).
  sessionVersion: { type: Number, default: 0, select: false },
  // Lien « mot de passe oublié » : empreinte du jeton envoyé par e-mail, jamais le jeton lui-même.
  resetTokenHash: { type: String, default: null, select: false },
  resetExpires:   { type: Date,   default: null, select: false },
  // Clés des derniers mouvements de solde : écrites avec le solde, dans la même opération (services/wallet.js).
  walletKeys: { type: [String], default: undefined, select: false },
  isActive: {
    type: Boolean,
    default: true,
  },
  isMaintenanceAllowed: {
    type: Boolean,
    default: false,
  },

  // âœ… 2FA TOTP
  twoFactorSecret: {
    type: String,
    select: false, // jamais renvoyé par défaut
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false,
  },
  // Vrai après « mot de passe oublié », jusqu'à la prochaine connexion avec l'application : d'ici là, pas de code
  // par email, sinon la boîte mail suffirait à elle seule pour entrer.
  appCodeOnly: { type: Boolean, default: false, select: false },

  // B-1 fix : verrouillage de compte après N échecs de connexion
  failedLoginAttempts: {
    type: Number,
    default: 0,
    select: false,
  },
  lockUntil: {
    type: Date,
    default: null,
    select: false,
  },
  // Pas de temps du dernier code TOTP accepté pour une action sensible : un code ne sert qu'une fois (utils/totp.js).
  lastTotpStep: {
    type: Number,
    default: null,
    select: false,
  },

  phone: {
    type: String,
    default: '',
    trim: true,
  },
  country: {
    type: String,
    default: 'GN',
    maxlength: 2,
  },
  language: {
    type: String,
    enum: ['fr', 'en'],
    default: 'fr',
  },

  // Vérification email à l'inscription
  isEmailVerified:     { type: Boolean, default: false },
  emailVerifyCode:     { type: String,  default: null, select: false },
  emailVerifyExpires:  { type: Date,    default: null, select: false },

  // Email OTP (connexion après 4h d'inactivité)
  lastLoginAt:    { type: Date,   default: null, select: false },
  emailOtpCode:   { type: String, default: null, select: false },
  emailOtpExpires:{ type: Date,   default: null, select: false },

}, {
  timestamps: true,
});

UserSchema.index({ resetTokenHash: 1 }, { partialFilterExpression: { resetTokenHash: { $type: 'string' } } });

// ─── Hash password ────────────────────────────────────────────────────────────
UserSchema.pre('save', async function () {
  // $locals.passwordHashed : mot de passe déjà haché à l'inscription (PendingRegistration),
  // le hacher une 2e fois rendrait la connexion impossible.
  if (!this.isModified('password') || this.$locals.passwordHashed) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

// ─── Compare password ─────────────────────────────────────────────────────────
UserSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// ─── Generate employee code ───────────────────────────────────────────────────
UserSchema.statics.generateEmployeeCode = async function(name, email) {
  const nameChars  = name.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 3);
  const emailChars = email.split('@')[0].slice(0, 2).toUpperCase();
  const randomNum  = Math.floor(1000 + Math.random() * 9000);
  const baseCode   = `${nameChars}${emailChars}${randomNum}`;

  let codeExists = await this.findOne({ employeeCode: baseCode });
  if (!codeExists) return baseCode;

  let counter = 1;
  while (codeExists) {
    const newCode = `${baseCode}-${counter}`;
    codeExists = await this.findOne({ employeeCode: newCode });
    if (!codeExists) return newCode;
    counter++;
  }
};

const User = mongoose.model('User', UserSchema);
module.exports = User;

