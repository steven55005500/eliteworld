// routes/roi.js
const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const User = require("../models/User");
const { settleUserLots, lotView } = require("../utils/roiLots");

/**
 * Helper to safely read a field from a lot with several possible names
 */
function pick(...vals) {
  for (const v of vals) {
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

/**
 * Normalize a JS Date or ISO string into a Date object
 */
function toDate(d) {
  if (!d) return null;
  if (d instanceof Date) return d;
  const parsed = new Date(d);
  if (!isNaN(parsed.getTime())) return parsed;
  return null;
}

/**
 * GET /api/roi/settle — credit missed days across lots
 */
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
    console.error("ROI settle error:", e);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

/**
 * GET /api/roi/lots — read-only lot status
 */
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
    console.error("ROI lots error:", e);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

/**
 * GET /api/roi/history — returns per-day ROI entries (most recent first)
 *
 * This reconstructs per-day ROI credits from each lot. It tries to be defensive
 * about field names — if your lotView exposes different names, adjust accordingly.
 *
 * Response:
 *   { success: true, history: [{ _id, type: "Daily ROI", amount, createdAt, lotId, dayIndex }, ...] }
 */
router.get("/history", auth, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const rawLots = user.roiLots || [];
    const normalizedLots = rawLots.map((raw) => {
      // prefer the lotView normalized shape if available
      try {
        const v = lotView(raw) || {};
        return { __raw: raw, ...v };
      } catch (e) {
        // if lotView throws, fallback to raw
        return { __raw: raw, ...raw };
      }
    });

    const entries = [];

    normalizedLots.forEach((lot) => {
      // Determine lot id
      const lotId = pick(lot._id, lot.id, lot.lotId, lot.__raw && lot.__raw._id, null);

      // createdAt / start date fallbacks
      const createdAtCandidate = pick(
        lot.createdAt,
        lot.startDate,
        lot.start,
        lot.purchasedAt,
        lot.__raw && lot.__raw.createdAt,
        lot.__raw && lot.__raw.startDate,
        Date.now()
      );
      const start = toDate(createdAtCandidate) || new Date();

      // daysUsed / daysMax fallbacks
      const daysUsed = Number(
        pick(
          lot.daysUsed,
          lot.usedDays,
          lot.roiDaysUsed,
          lot.__raw && lot.__raw.daysUsed,
          lot.__raw && lot.__raw.usedDays,
          0
        )
      ) || 0;

      const daysMax = Number(
        pick(
          lot.daysMax,
          lot.roiDaysMax,
          lot.maxDays,
          lot.__raw && lot.__raw.daysMax,
          20
        )
      ) || 20;

      // dailyAmount fallbacks: try explicit dailyAmount/dailyEarn, otherwise compute
      let dailyAmount = pick(
        lot.dailyAmount,
        lot.dailyEarn,
        lot.perDayAmount,
        lot.__raw && lot.__raw.dailyAmount,
        null
      );

      if (dailyAmount == null) {
        // fallback compute: if lot has totalEarnable or totalROI and daysMax, divide
        const totalForLot = Number(pick(lot.totalAmount, lot.totalEarnable, lot.totalROI, lot.__raw && lot.__raw.totalAmount, 0)) || 0;
        if (totalForLot && daysMax) {
          dailyAmount = totalForLot / daysMax;
        } else {
          // fallback to zero
          dailyAmount = 0;
        }
      }

      const used = Math.max(0, Math.min(daysUsed, daysMax)); // clamp

      for (let i = 0; i < used; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        entries.push({
          _id: `${lotId || "lot"}-roi-${i}`,
          type: "Daily ROI",
          status: "Credited",
          amount: Number(Number(dailyAmount || 0).toFixed(4)),
          createdAt: d.toISOString(),
          lotId,
          dayIndex: i + 1,
        });
      }
    });

    // sort desc (most recent first)
    entries.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return res.json({ success: true, history: entries });
  } catch (e) {
    console.error("ROI history error:", e);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
