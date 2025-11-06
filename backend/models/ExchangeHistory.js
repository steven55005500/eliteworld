// models/ExchangeHistory.js
const mongoose = require("mongoose");
const ExchangeHistorySchema = new mongoose.Schema(
  {
    userId: { type: String, index: true },
    amount: { type: Number, required: true },
    type: { type: String, default: "Exchange to TP" },
    status: { type: String, default: "Completed" },
  },
  { timestamps: true }
);
module.exports = mongoose.model("ExchangeHistory", ExchangeHistorySchema);
