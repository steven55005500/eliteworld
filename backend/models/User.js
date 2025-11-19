// models/User.js
const mongoose = require("mongoose");
const crypto = require("crypto");

// Subdocument Schema for each ROI Lot
const RoiLotSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    snapshotROI: { type: Number, required: true },
    daysCredited: { type: Number, default: 0 },
    maxDays: { type: Number, default: 20 },
    startedAt: { type: Date, default: () => new Date() },
    lastSettled: { type: Date, default: null },
    closed: { type: Boolean, default: false },
  },
  { _id: true }
);

// Referral level subdocument
const ReferralLevelSchema = new mongoose.Schema(
  {
    userCount: { type: Number, default: 0 },
    purchaseAmount: { type: Number, default: 0 },
    reward: { type: Number, default: 0 },
  },
  { _id: false }
);

// Main User Schema
const UserSchema = new mongoose.Schema(
  {
    // Basic user info
    name: { type: String, required: true },
    email: { type: String, unique: true, sparse: true },
    mobile: { type: String, unique: true, sparse: true },
    password: { type: String, required: true },

    // Unique IDs
    userId: { type: String, unique: true, required: true },
    sponsorId: { type: String, default: null },
    referralId: { type: String, unique: true, required: true },

    // Telegram integration
    tgId: { type: String, index: true, unique: true, sparse: true }, // NEW: Telegram user id (string)
    lastSeenAt: { type: Date, default: null }, // last activity from Telegram / bot
    lastLoginAt: { type: Date, default: null }, // last web login

    // Account fields
    tradePower: { type: Number, default: 0 },
    totalEarned: { type: Number, default: 0 },

    // ROI display / legacy fields
    dailyROI: { type: Number, default: 5.5 },
    lastSettlement: { type: Date, default: null },

    // Legacy / counts
    roiDaysCount: { type: Number, default: 0 },
    maxROIDays: { type: Number, default: 20 },

    // Per-deposit ROI Lots
    roiLots: { type: [RoiLotSchema], default: [] },

    // Referral fields
    referralTreePath: { type: [String], default: [] },
    isFirstPurchaseDone: { type: Boolean, default: false },

    referralTotals: {
      totalEarned: { type: Number, default: 0 },
      pending: { type: Number, default: 0 },
      claimableAmount: { type: Number, default: 0 },
    },

    referralLevels: {
      type: [ReferralLevelSchema],
      default: () => Array.from({ length: 10 }).map(() => ({ userCount: 0, purchaseAmount: 0, reward: 0 })),
    },

    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Pre-save hooks & safeguards
UserSchema.pre("save", function (next) {
  try {
    this.updatedAt = Date.now();

    // generate referralId if missing
    if (!this.referralId) {
      this.referralId = crypto.randomBytes(4).toString("hex").toUpperCase();
    }

    // ensure referralLevels length 10
    if (!this.referralLevels || this.referralLevels.length < 10) {
      const existing = this.referralLevels || [];
      this.referralLevels = Array.from({ length: 10 }).map((_, i) => existing[i] || { userCount: 0, purchaseAmount: 0, reward: 0 });
    }

    // ensure referralTotals exists
    if (!this.referralTotals) {
      this.referralTotals = { totalEarned: 0, pending: 0, claimableAmount: 0 };
    }

    next();
  } catch (err) {
    next(err);
  }
});

// Optional: helper method to link tgId safely
UserSchema.methods.linkTelegram = async function (tgId) {
  this.tgId = String(tgId);
  this.lastSeenAt = new Date();
  return this.save();
};

module.exports = mongoose.models.User || mongoose.model("User", UserSchema);
