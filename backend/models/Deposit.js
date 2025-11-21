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
      enum: ["pending", "on_chain_confirmed", "confirmed", "rejected"],
      default: "pending",
    },

    network: { type: String, default: "BSC/BEP20" },

    // 🔴 IMPORTANT: yahan se default & unique hata diya
    txHash: {
      type: String,
      index: true,   // sirf normal index flag
      // ❌ default: null  MAT RAKHNA
      // ❌ unique: true   yahan mat rakho
      // ❌ sparse: true   yahan mat rakho
    },

    txMeta: { type: mongoose.Schema.Types.Mixed, default: null },

    note: { type: String, default: null },

    adminCreated: { type: String, default: null },
    processedAt: { type: Date, default: null },

    credited: { type: Boolean, default: false },
    creditedAt: { type: Date, default: null },
    adminConfirmedBy: { type: String, default: null },
    adminConfirmedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Helpful composite index
DepositSchema.index({ userId: 1, ref: 1 });

// ✅ Unique + sparse index yahan define karo (field pe nahi)
DepositSchema.index({ txHash: 1 }, { unique: true, sparse: true, name: "txHash_1" });

module.exports = mongoose.model("Deposit", DepositSchema);
