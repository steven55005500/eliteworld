// models/Pending.js  (update your existing file)
const mongoose = require("mongoose");

const PendingSchema = new mongoose.Schema(
  {
    ref: { type: String, unique: true, required: true, index: true },
    userId: { type: String, required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    address: {
      type: String,
      required: true,
      set: v => (v ? String(v).toLowerCase() : v),
      index: true,
    },
    derivationIndex: { type: Number, default: null, index: true }, // new
    network: { type: String, default: "BSC/BEP20" },
    status: { type: String, enum: ["pending", "received", "expired"], default: "pending", index: true },
    txHash: { type: String, default: null, index: true },
    expiresAt: { type: Date, required: true, index: true },
    swept: { type: Boolean, default: false },         // new: whether funds moved to master
    sweepTxHash: { type: String, default: null },     // new
    createdAt: { type: Date, default: Date.now, immutable: true },
  },
  { versionKey: false }
);

PendingSchema.index({ address: 1, status: 1, expiresAt: 1, createdAt: -1 });
module.exports = mongoose.model("Pending", PendingSchema);
