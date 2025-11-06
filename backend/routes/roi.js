// routes/roi.js
const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const User = require("../models/User");
const { settleUserLots, lotView } = require("../utils/roiLots");

// GET /api/roi/settle — credit missed days across lots
router.get("/settle", auth, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const result = await settleUserLots(user);
    return res.json({
      success: true,
      creditedNow: result.totalCredited,
      totalEarned: Number((user.totalEarned || 0).toFixed(4)),
      lastSettlement: user.lastSettlement,
      lots: (user.roiLots || []).map(lotView),
    });
  } catch (e) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET /api/roi/lots — read-only lot status
router.get("/lots", auth, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    return res.json({
      success: true,
      lots: (user.roiLots || []).map(lotView),
      tradePower: Number((user.tradePower || 0).toFixed(4)),
      totalEarned: Number((user.totalEarned || 0).toFixed(4)),
    });
  } catch (e) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
