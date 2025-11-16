// backend/models/Deposit.js
const mongoose = require("mongoose");

const DepositSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },

    // Optional (old deposits may have ref from Pending.js)
    ref: { type: String, index: true, required: false, default: null },

    amount: { type: Number, required: true },

    currency: { type: String, default: "USDT" },       // NEW
    method: { type: String, default: "manual" },       // NEW manual / manual_with_tx / auto / deposit_scan
    status: {
      type: String,
      enum: ["pending", "confirmed", "rejected"],
      default: "pending",
    }, // NEW

    network: { type: String, default: "BSC/BEP20" },

    // Critical: UNIQUE sparse prevents duplicates
    txHash: {
      type: String,
      default: null,
      index: true,
      sparse: true,      // allows many nulls
      unique: true,      // prevents duplicate non-null
    },

    txMeta: { type: mongoose.Schema.Types.Mixed, default: null }, // blockNumber, gasUsed, etc

    note: { type: String, default: null },

    adminCreated: { type: String, default: null }, // NEW who created deposit
    processedAt: { type: Date, default: null }, // NEW for confirmed deposits
  },
  { timestamps: true, versionKey: false }
);

// Helpful composite index
DepositSchema.index({ userId: 1, ref: 1 });

module.exports = mongoose.model("Deposit", DepositSchema);
