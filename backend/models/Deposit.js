// backend/models/Deposit.js
const mongoose = require("mongoose");

const DepositSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    ref: { type: String, index: true, required: false }, // ref from Pending (optional for older records)
    amount: { type: Number, required: true },
    network: { type: String, default: "BSC/BEP20" },
    txHash: { type: String, default: null, index: true },
    // optional: keep who processed / notes
    note: { type: String, default: null },
  },
  { timestamps: true, versionKey: false }
);

// helpful composite index for queries by user + ref
DepositSchema.index({ userId: 1, ref: 1 });
module.exports = mongoose.model("Deposit", DepositSchema);
