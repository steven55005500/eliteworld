// models/User.js
const mongoose = require("mongoose");
const crypto = require("crypto");

// 🔹 Subdocument Schema for each ROI Lot (1 lot = 1 deposit's 20-day ROI cycle)
const RoiLotSchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: true, // deposit amount
      min: 0,
    },
    snapshotROI: {
      type: Number,
      required: true, // ROI % locked at deposit time
    },
    daysCredited: {
      type: Number,
      default: 0, // how many days ROI already credited
    },
    maxDays: {
      type: Number,
      default: 20, // usually 20-day cycle
    },
    startedAt: {
      type: Date,
      default: () => new Date(), // date of deposit
    },
    lastSettled: {
      type: Date,
      default: null, // last ROI credit timestamp
    },
    closed: {
      type: Boolean,
      default: false, // true if completed or manually closed
    },
  },
  { _id: true }
);

// ---- Referral level subdocument (for UI aggregates) ----
const ReferralLevelSchema = new mongoose.Schema(
  {
    userCount: { type: Number, default: 0 },
    purchaseAmount: { type: Number, default: 0 }, // store in TP (or USD) depending on choice
    reward: { type: Number, default: 0 }, // in USD (or chosen currency)
  },
  { _id: false }
);

// 🔹 Main User Schema
const UserSchema = new mongoose.Schema(
  {
    // 👤 Basic user info
    name: { type: String, required: true },
    email: { type: String, unique: true, sparse: true },
    mobile: { type: String, unique: true, sparse: true },
    password: { type: String, required: true },

    // 🆔 Unique IDs
    userId: { type: String, unique: true, required: true },
    sponsorId: { type: String, default: null }, // direct sponsor (stores sponsor's userId)
    referralId: { type: String, unique: true, required: true }, // user’s public referral code (you already had this)

    // 💰 Account fields
    tradePower: { type: Number, default: 0 }, // active capital
    totalEarned: { type: Number, default: 0 }, // total ROI earned

    // 📈 ROI display / legacy fields
    dailyROI: { type: Number, default: 5.5 }, // 5.5% default slab for UI only
    lastSettlement: { type: Date, default: null }, // last global ROI settlement time

    // 🧮 Legacy fields (for backward compatibility)
    roiDaysCount: { type: Number, default: 0 },
    maxROIDays: { type: Number, default: 20 },

    // 🧾 New Per-Deposit ROI Lots (array of RoiLotSchema)
    roiLots: { type: [RoiLotSchema], default: [] },

    // ---- NEW Referral fields ----
    // referralTreePath: array of ancestor userIds (immediate sponsor first)
    referralTreePath: { type: [String], default: [] },

    // mark whether this user already did a qualifying first purchase
    isFirstPurchaseDone: { type: Boolean, default: false },

    // totals used by referral UI & claiming
    referralTotals: {
      totalEarned: { type: Number, default: 0 }, // already paid out
      pending: { type: Number, default: 0 }, // pending (if any)
      claimableAmount: { type: Number, default: 0 }, // currently claimable
    },

    // aggregated statistics per level (10 levels)
    referralLevels: {
      type: [ReferralLevelSchema],
      default: () => Array.from({ length: 10 }).map(() => ({ userCount: 0, purchaseAmount: 0, reward: 0 })),
    },

    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Ensure referralLevels length, ensure referralId exists
UserSchema.pre("save", function (next) {
  this.updatedAt = Date.now();

  // generate referralId if missing (keeping your existing scheme: generate short hex)
  if (!this.referralId) {
    this.referralId = crypto.randomBytes(4).toString("hex");
  }

  // ensure referralLevels is length 10
  if (!this.referralLevels || this.referralLevels.length < 10) {
    const existing = this.referralLevels || [];
    this.referralLevels = Array.from({ length: 10 }).map((_, i) => {
      return existing[i] || { userCount: 0, purchaseAmount: 0, reward: 0 };
    });
  }

  // ensure referralTotals exists
  if (!this.referralTotals) {
    this.referralTotals = { totalEarned: 0, pending: 0, claimableAmount: 0 };
  }

  next();
});

module.exports = mongoose.model("User", UserSchema);
