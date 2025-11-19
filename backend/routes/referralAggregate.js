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

    // user exist check
    const user = await User.findOne({ userId }).lean();
    if (!user) return res.status(404).json({ message: "User not found" });

    // saare income history -> Direct, Level N, Payout
    const hist = await IncomeHistory.find({ userId }).lean();

    // level wise bucket
    const levels = Array.from({ length: 10 }).map((_, i) => ({
      level: i + 1,
      userCount: 0,
      purchaseAmount: 0,
      reward: 0,
      _fromSet: new Set(),
    }));

    let totalReferralEarned = 0; // Direct + Level rewards ka sum
    let totalReferralPaid = 0;   // Payout entries ka sum

    for (const h of hist) {
      if (!h || !h.type) continue;

      // 🔹 Payout = claims jo ho chuke
      if (h.type === "Payout") {
        totalReferralPaid += Number(h.amount || 0);
        continue;
      }

      // 🔹 Direct → Level 1 reward
      if (h.type === "Direct") {
        const amt = Number(h.amount || 0);
        levels[0].reward += amt;
        totalReferralEarned += amt;

        if (h.fromUserId) levels[0]._fromSet.add(h.fromUserId);
        if (h.purchaseAmount)
          levels[0].purchaseAmount += Number(h.purchaseAmount || 0);

        continue;
      }

      // 🔹 "Level 1", "Level 2", ...
      const m = (h.type || "").match(/^Level\s+(\d+)/i);
      if (m) {
        const lvl = Number(m[1]);
        if (lvl >= 1 && lvl <= 10) {
          const idx = lvl - 1;
          const amt = Number(h.amount || 0);

          levels[idx].reward += amt;
          totalReferralEarned += amt;

          if (h.fromUserId) levels[idx]._fromSet.add(h.fromUserId);
          if (h.purchaseAmount)
            levels[idx].purchaseAmount += Number(h.purchaseAmount || 0);
        }
      }
    }

    // finalize level stats
    const resultLevels = levels.map((l) => ({
      level: l.level,
      userCount: l._fromSet.size,
      purchaseAmount: Math.round((l.purchaseAmount || 0) * 100) / 100,
      reward: Math.round((l.reward || 0) * 100) / 100,
    }));

    // ✅ total referral earned (lifetime)
    const totalEarned = Math.round(totalReferralEarned * 100) / 100;

    // ✅ kitna claimable hai = earned - already paid
    const rawClaimable = totalReferralEarned - totalReferralPaid;
    const claimableAmount = Math.max(0, Math.round(rawClaimable * 100) / 100);

    return res.json({
      totalEarned,
      pending: 0,
      claimableAmount,
      levels: resultLevels,
    });
  } catch (err) {
    console.error("referralAggregate error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

/**
 * POST /api/referrals/claim
 * Body: { userId }
 * - Calculates claimable referral amount from IncomeHistory:
 *   (Direct + Level) - Payout
 * - Adds that to user.totalEarned (You Earned wallet)
 * - Records a Payout entry
 */
router.post("/claim", async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId)
      return res
        .status(400)
        .json({ success: false, message: "missing userId" });

    const user = await User.findOne({ userId });
    if (!user)
      return res
        .status(404)
        .json({ success: false, message: "User not found" });

    // saara history lo
    const hist = await IncomeHistory.find({ userId }).lean();

    let totalReferralEarned = 0;
    let totalReferralPaid = 0;

    for (const h of hist) {
      if (!h || !h.type) continue;

      if (h.type === "Payout") {
        totalReferralPaid += Number(h.amount || 0);
        continue;
      }

      if (h.type === "Direct") {
        totalReferralEarned += Number(h.amount || 0);
        continue;
      }

      const m = (h.type || "").match(/^Level\s+(\d+)/i);
      if (m) {
        totalReferralEarned += Number(h.amount || 0);
      }
    }

    // claimable = earned - paid
    let claimable = totalReferralEarned - totalReferralPaid;
    if (!claimable || claimable <= 0) {
      return res.json({
        success: false,
        message: "Nothing to claim",
      });
    }

    // round to 2 decimals
    claimable = Math.round(claimable * 100) / 100;

    // ✅ You Earned wallet me add karo (withdraw yahi se hoga)
    user.totalEarned = Number(user.totalEarned || 0) + claimable;

    // ✅ Payout history entry create karo
    await IncomeHistory.create({
      userId: user.userId,
      fromUserId: user.userId,
      type: "Payout",
      amount: claimable,
      status: "Paid",
    });

    await user.save();

    return res.json({
      success: true,
      paid: claimable,
    });
  } catch (err) {
    console.error("claim error:", err);
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

module.exports = router;
