// models/Deposit.js
const mongoose = require("mongoose");

const DepositSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true },
    amount: { type: Number, required: true },
  },
  { timestamps: true }  // ✅ createdAt, updatedAt auto milenge
);

module.exports = mongoose.model("Deposit", DepositSchema);
