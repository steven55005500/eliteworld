// routes/trade.js
const express = require("express");
const router = express.Router();
const User = require("../models/User");
const auth = require("../middleware/auth");
const ExchangeHistory = require("../models/ExchangeHistory");
const { getROI, settleUserLots, lotView, makeNewLotForDeposit } = require("../utils/roiLots");

const to4 = (n) => Number(Number(n || 0).toFixed(4));
const to2 = (n) => Number(Number(n || 0).toFixed(2));

router.post("/exchange", auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const amt = Number.parseFloat(req.body?.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ success: false, message: "Invalid amount" });
    }

    const user = await User.findOne({ userId });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    // 1) settle all existing lots
    const preSettle = await settleUserLots(user);

    // 2) check You Earned balance
    const balance = to4(user.totalEarned);
    if (balance < amt) {
      return res.status(400).json({
        success: false,
        message: "Insufficient balance",
        available: to2(balance),
      });
    }

    // 3) capture pre-TP for correct slab calc, then move funds
    const preTP = to4(user.tradePower || 0);
    user.totalEarned = to4(balance - amt);
    user.tradePower  = to4(preTP + amt);

    // 4) open a new 20-day lot for the exchanged amount (so it earns ROI)
    makeNewLotForDeposit(user, amt, { baseTP: preTP });

    // 5) persist user (lots + mirrors already handled in helpers)
    await user.save();

    // 6) write history (best effort)
    await ExchangeHistory.create({
      userId,
      amount: to4(amt),
      type: "Exchange to TP",
      status: "Completed",
    });

    const dailyROI = getROI(user.tradePower);
    const dailyEarn = to2(user.tradePower * (dailyROI / 100));

    return res.json({
      success: true,
      message: `Successfully exchanged $${to2(amt)} to TP balance.`,
      tradePower: to2(user.tradePower),
      balance: to2(user.totalEarned),          // "You Earned" after exchange
      dailyROI,
      dailyEarn,
      creditedOnSettle: preSettle.totalCredited,
      roiDaysUsed: user.roiDaysCount || 0,     // mirrors updated by settle/helper
      roiDaysLeft: Math.max(0, (user.maxROIDays ?? 20) - (user.roiDaysCount ?? 0)),
      roiDaysMax: user.maxROIDays ?? 20,
      lastSettlement: user.lastSettlement || null,
      lots: (user.roiLots || []).map(lotView), // <-- you’ll now see a lot for each exchange
    });
  } catch (err) {
    console.error("Exchange error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

router.get("/update", auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const user = await User.findOne({ userId });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const result = await settleUserLots(user);
    const roi = getROI(user.tradePower || 0);

    return res.json({
      success: true,
      tradePower: to4(user.tradePower || 0),
      totalEarned: to4(user.totalEarned || 0),
      dailyROI: roi,
      earnedToday: to4(result.totalCredited || 0),
      settlementTime: user.lastSettlement,
      roiDaysUsed: user.roiDaysCount || 0,
      roiDaysLeft: Math.max(0, (user.maxROIDays ?? 20) - (user.roiDaysCount ?? 0)),
      roiDaysMax: user.maxROIDays ?? 20,
      lots: (user.roiLots || []).map(lotView),
    });
  } catch (error) {
    console.error("Trade update error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

router.get("/history", auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const history = await ExchangeHistory.find({ userId }).sort({ createdAt: -1 });
    return res.json({ success: true, history });
  } catch (err) {
    console.error("Fetch history error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
