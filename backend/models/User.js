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
      required: true,
      unique: true,
      trim: true
    },

    mobile: {
      type: String,
      required: true,
      unique: true,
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
      required: true,
      trim: true
    },

    address: {
      type: String,
      required: true,
      trim: true
    },

    // ================= PASSWORD =================

    password: {
      type: String,
      required: true,
      minlength: 6
    },

    // ================= UNIQUE CENTER CODE =================

    centerCode: {
      type: String,
      required: true,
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
