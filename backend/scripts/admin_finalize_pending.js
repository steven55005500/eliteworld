// backend/scripts/admin_finalize_pending.js
// Usage: node scripts/admin_finalize_pending.js <PENDING_ID_OR_REF> <TX_HASH> <AMOUNT>
// Example: node scripts/admin_finalize_pending.js abc123 0xabc... 1.00

require("dotenv").config({ path: require("path").join(__dirname, "..", "..", ".env") });
const mongoose = require("mongoose");
const Pending = require("../models/Pending");
const User = require("../models/User");
const Deposit = require("../models/Deposit");
const { settleUserLots, makeNewLotForDeposit } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

async function main() {
  const [,, idOrRef, txHash, amountStr] = process.argv;
  if (!idOrRef || !txHash || !amountStr) {
    console.error("Usage: node admin_finalize_pending.js <PENDING_ID_OR_REF> <TX_HASH> <AMOUNT>");
    process.exit(1);
  }

  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI not set in .env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI, { dbName: "eliteworld" });

  const pending = await Pending.findOne({ $or: [{ _id: idOrRef }, { ref: idOrRef }] });
  if (!pending) {
    console.error("Pending not found:", idOrRef);
    process.exit(1);
  }

  const user = await User.findOne({ userId: pending.userId });
  if (!user) {
    console.error("User not found for pending:", pending.userId);
    process.exit(1);
  }

  const amount = Number(amountStr);
  if (isNaN(amount) || amount <= 0) {
    console.error("Invalid amount:", amountStr);
    process.exit(1);
  }

  try {
    // mark received
    pending.status = "received";
    pending.txHash = txHash;
    await pending.save();

    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });
    // create Deposit
    await Deposit.create({
  userId: user.userId,
  ref: pending.ref,
  amount: Math.round(amount * 1e4) / 1e4,
  network: pending.network || "BSC/BEP20",
  method: pending.method || "onchain",
  txHash,
  status: "confirmed",
  credited: true,
  creditedAt: new Date(),
  processedAt: new Date(),
  adminConfirmedBy: "admin-script",
  adminConfirmedAt: new Date(),
});

// update user's balance + tradePower
user.totalEarned = Number((user.totalEarned || 0)) + amount;
await payReferralOnDeposit(user, amount, { priorDeposits }).catch(e => console.error("Referral failed:", e));
const preTP = Number(user.tradePower || 0);
user.tradePower = Math.round((preTP + amount) * 1e4) / 1e4;
makeNewLotForDeposit(user, amount, { baseTP: preTP });
await user.save();


    console.log("Successfully finalized pending:", pending.ref || pending._id);
    process.exit(0);
  } catch (e) {
    console.error("Error finalizing pending:", e);
    process.exit(1);
  }
}

main();
