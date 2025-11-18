// routes/referralAggregate.js
const express = require("express");
const router = express.Router();
const IncomeHistory = require("../models/IncomeHistory");
const User = require("../models/User");

/**
 * GET /api/referrals/aggregate/:userId
 * Returns aggregated referral stats for UI (levels 1..10).
 */
router.get("/aggregate/:userId", async (req, res) => {
  try {
    const { userId } = req.params;

    // fetch user to show totalEarned
    const user = await User.findOne({ userId }).lean();
    if (!user) return res.status(404).json({ message: "User not found" });

    // fetch income history where this user is the recipient (referrer)
    const hist = await IncomeHistory.find({ userId }).lean();

    // prepare level buckets
    const levels = Array.from({ length: 10 }).map((_, i) => ({
      level: i + 1,
      userCount: 0,
      purchaseAmount: 0,
      reward: 0,
      _fromSet: new Set()
    }));

    for (const h of hist) {
      if (!h || !h.type) continue;

      // Direct → Level 1 reward
      if (h.type === "Direct") {
        levels[0].reward += Number(h.amount || 0);
        if (h.fromUserId) levels[0]._fromSet.add(h.fromUserId);
        if (h.purchaseAmount) levels[0].purchaseAmount += Number(h.purchaseAmount || 0);
        continue;
      }

      // Level N entries: "Level 1", "Level 2", ...
      const m = (h.type || "").match(/^Level\s+(\d+)/i);
      if (m) {
        const lvl = Number(m[1]);
        if (lvl >= 1 && lvl <= 10) {
          const idx = lvl - 1;

          levels[idx].reward += Number(h.amount || 0);
          if (h.fromUserId) levels[idx]._fromSet.add(h.fromUserId);
          if (h.purchaseAmount) levels[idx].purchaseAmount += Number(h.purchaseAmount || 0);
        }
      }
    }

    // finalize counts
    const resultLevels = levels.map((l) => ({
      level: l.level,
      userCount: l._fromSet.size,
      purchaseAmount: Math.round((l.purchaseAmount || 0) * 100) / 100,
      reward: Math.round((l.reward || 0) * 100) / 100
    }));

    return res.json({
      totalEarned: user.totalEarned || 0,
      pending: 0,
      claimableAmount: user.totalEarned || 0, // Auto-credit → Claim directly
      levels: resultLevels
    });
  } catch (err) {
    console.error("referralAggregate error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

/**
 * POST /api/referrals/claim
 * Body: { userId }
 * Deducts full referral earnings & records payout.
 */
router.post("/claim", async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId)
      return res.status(400).json({ success: false, message: "missing userId" });

    // find user
    const user = await User.findOne({ userId });
    if (!user)
      return res.status(404).json({ success: false, message: "User not found" });

    // referral earnings available to claim
    const amount = Number(user.totalEarned || 0);
    if (!amount || amount <= 0) {
      return res.json({ success: false, message: "Nothing to claim" });
    }

    // add payout record in IncomeHistory
    await IncomeHistory.create({
      userId: user.userId,
      fromUserId: user.userId,
      type: "Payout",
      amount,
      status: "Paid"
    });

    // clear referral earnings
    user.totalEarned = 0;
    await user.save();

    return res.json({ success: true, paid: amount });
  } catch (err) {
    console.error("claim error:", err);
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

module.exports = router;
