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
    select: false, // jamais renvoyÃ© par dÃ©faut
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false,
  },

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

// â”€â”€â”€ Hash password â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// â”€â”€â”€ Compare password â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
UserSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// â”€â”€â”€ Generate employee code â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

