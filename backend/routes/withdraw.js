// routes/withdraw.js
const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const User = require("../models/User");
const Withdrawal = require("../models/Withdrawal");

// helpers
const to4 = (n) => Number((Number(n) || 0).toFixed(4));
const isBSC = (addr = "") => /^0x[a-fA-F0-9]{40}$/.test(String(addr).trim());

/**
 * POST /api/withdraw/request
 * Manual flow:
 *  - Validate amount & wallet
 *  - Atomically deduct user's totalEarned (lock funds)
 *  - Create Withdrawal with status = "pending"
 */
router.post("/request", auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const amountRaw = req.body?.amount;
    const walletRaw = req.body?.wallet;

    const amount = to4(amountRaw);
    const wallet = String(walletRaw || "").trim();

    // ---- Validation
    if (!Number.isFinite(amount) || amount < 1) {
      return res.status(400).json({ success: false, message: "Minimum $1 required" });
    }
    if (!isBSC(wallet)) {
      return res.status(400).json({ success: false, message: "Invalid BSC address (0x...40 hex)" });
    }

    // ---- Atomic balance decrement (prevents race conditions/double spend)
    const updated = await User.findOneAndUpdate(
      { userId, totalEarned: { $gte: amount } },
      { $inc: { totalEarned: -amount } },
      { new: true }
    );
    if (!updated) {
      return res.status(400).json({ success: false, message: "Insufficient balance" });
    }

    // ---- Record withdrawal (MANUAL: start as pending)
    await Withdrawal.create({
      userId,
      amount,
      wallet,
      status: "pending", // manual approval needed
    });

    return res.json({
      success: true,
      message: `✅ Withdrawal request of $${amount.toFixed(2)} submitted. Awaiting admin approval.`,
      newBalance: to4(updated.totalEarned),
    });
  } catch (err) {
    console.error("Withdraw request error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

/**
 * GET /api/withdraw/history
 */
router.get("/history", auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const history = await Withdrawal.find({ userId }).sort({ createdAt: -1 });
    return res.json({ success: true, history });
  } catch (err) {
    console.error("History fetch error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
