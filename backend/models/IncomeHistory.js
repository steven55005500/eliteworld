// models/IncomeHistory.js
const mongoose = require("mongoose");

const IncomeHistorySchema = new mongoose.Schema({
  userId: { type: String, required: true },      // receiver (upline)
  fromUserId: { type: String, required: true },  // depositor (downline)
  type: { type: String, required: true },        // "Direct" | "Level 1" ... "Level 10"
  amount: { type: Number, required: true },
}, { timestamps: true });

module.exports = mongoose.model("IncomeHistory", IncomeHistorySchema);
