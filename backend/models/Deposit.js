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

    // Status now includes on_chain_confirmed for chain-confirmed-but-not-admin-approved
    status: {
      type: String,
      enum: ["pending", "on_chain_confirmed", "confirmed", "rejected"],
      default: "pending",
    },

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

    adminCreated: { type: String, default: null }, // who created deposit (admin or system)
    processedAt: { type: Date, default: null }, // when processed (confirmed/rejected)

    // NEW: crediting / audit fields
    credited: { type: Boolean, default: false }, // if user's app balance was incremented
    creditedAt: { type: Date, default: null },
    adminConfirmedBy: { type: String, default: null },
    adminConfirmedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Helpful composite index
DepositSchema.index({ userId: 1, ref: 1 });

module.exports = mongoose.model("Deposit", DepositSchema);
