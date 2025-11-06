// models/Withdrawal.js
const mongoose = require("mongoose");

const withdrawalSchema = new mongoose.Schema(
  {
    userId:   { type: String, required: true, index: true },
    amount:   { type: Number, required: true, min: 0.01 },

    // user's destination wallet (where funds are sent)
    wallet:   { type: String, required: true },

    // Which network user asked for — default BSC since you're paying USDT BEP-20
    network:  { type: String, default: "BSC", enum: ["BSC", "TRC20", "ERC20"], index: true },

    // Status machine
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "paid"],
      default: "pending",
      index: true,
    },

    // --- On-chain settlement / audit ---
    txHash:        { type: String, default: null },           // real chain tx hash when paid
    tokenContract: { type: String, default: null },           // e.g. USDT BEP-20 address
    paidBy:        { type: String, default: null },           // admin signer address used
    confirmations: { type: Number, default: 0 },              // how many confs waited
    txMeta: {
      type: Object,
      default: null,                                          // optional: blockNumber, gasUsed, etc.
    },

    // Admin notes & timestamps
    note:        { type: String, default: null },
    processedAt: { type: Date,   default: null },
  },
  { timestamps: true } // createdAt, updatedAt
);

// Guard: if marking as paid, txHash must exist
withdrawalSchema.pre("save", function (next) {
  if (this.isModified("status") && this.status === "paid" && !this.txHash) {
    return next(new Error("txHash is required when status is 'paid'"));
  }
  next();
});

// Helpful indexes for admin lists
withdrawalSchema.index({ createdAt: -1 });
withdrawalSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.model("Withdrawal", withdrawalSchema);
