const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// ================= USER SCHEMA =================

const userSchema = new mongoose.Schema(
  {
    // ================= OWNER DETAILS =================

    fullName: {
      type: String,
      required: true,
      trim: true
    },

    username: {
      type: String,
      unique: true,
      trim: true
    },

    mobile: {
      type: String,
      required: false,
      unique: true,
      sparse: true,
      trim: true
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },

    // ================= PRINT CENTER DETAILS =================

    printCenterName: {
      type: String,
      trim: true
    },

    address: {
      type: String,
      
      trim: true
    },

    // ================= PASSWORD =================

    password: {
      type: String,
      required: false,
      minlength: 6
    },

    // ================= AUTH PROVIDER =================

provider: {
  type: String,
  enum: ['local', 'google', 'microsoft', 'apple'],
  default: 'local',
},

    // ================= UNIQUE CENTER CODE =================

    centerCode: {
      type: String,
      
      unique: true,
      trim: true,
      uppercase: true
    },

    // ================= CUSTOMER UPLOAD URL =================

    uploadUrl: {
      type: String,
      default: '',
      trim: true
    },

    // ================= QR CODE VALUE =================

    qrCode: {
      type: String,
      default: ''
    },

    // ================= CENTER STATUS =================

    active: {
      type: Boolean,
      default: true
    },

    role: {
      type: String,
      enum: ['owner', 'manager', 'operator', 'admin'],
      default: 'owner',
      index: true
    },

    printCenterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PrintCenter',
      default: null,
      index: true
    },

    passwordChangedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'users'
  }
);

// ================= PASSWORD COMPARISON =================

userSchema.methods.comparePassword = async function (
  enteredPassword
) {
  return await bcrypt.compare(
    enteredPassword,
    this.password
  );
};

// ================= EXPORT MODEL =================

module.exports = mongoose.model(
  'User',
  userSchema
);
