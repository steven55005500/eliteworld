// models/User.js
const mongoose = require("mongoose");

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
    sponsorId: { type: String, default: null }, // direct sponsor
    referralId: { type: String, unique: true, required: true }, // user’s public referral code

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
  },
  { timestamps: true }
);

 

// Export Model
module.exports = mongoose.model("User", UserSchema);
