// routes/deposit.js
const express = require("express");
const crypto = require("crypto");
const router = express.Router();

const User = require("../models/User");
const Deposit = require("../models/Deposit");
const Pending = require("../models/Pending");
const KeySeq = require("../models/KeySeq"); // ⬅️ atomic counter for HD index
const auth = require("../middleware/auth");

const { settleUserLots, makeNewLotForDeposit, lotView } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

const { HDNodeWallet, ethers } = require("ethers"); // ethers v6
const HD_BASE = process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0";

const r4 = (n) => Math.round((Number(n) || 0) * 1e4) / 1e4;

/* =====================================================
 * LEGACY: Direct credit (no on-chain check)
 * ===================================================== */
router.post("/create", auth, async (req, res) => {
  try {
    const num = Number(req.body?.amount);
    if (!Number.isFinite(num) || num <= 0) {
      return res.status(400).json({ success: false, message: "Invalid amount" });
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const preTP = Number(user.tradePower || 0);
    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });

    // 1) Settle existing lots
    const preSettle = await settleUserLots(user);

    // 2) Record this deposit
    await Deposit.create({ userId: user.userId, amount: r4(num) });

    // 3) Referral incomes
    await payReferralOnDeposit(user, num, { priorDeposits });

    // 4) Bump TP
    user.tradePower = r4(preTP + num);

    // 5) Open new 20-day lot using preTP to lock correct post-deposit slab
    makeNewLotForDeposit(user, num, { baseTP: preTP });

    // 6) Save user
    await user.save();

    return res.json({
      success: true,
      message: `✅ Deposit successful! +$${num.toFixed(2)} TP and a 20-day lot opened.`,
      tradePower: Number(user.tradePower.toFixed(2)),
      totalEarned: Number((user.totalEarned || 0).toFixed(2)),
      creditedOnSettle: preSettle.totalCredited,
      lastSettlement: user.lastSettlement,
      lots: (user.roiLots || []).map(lotView),
    });
  } catch (error) {
    console.error("Deposit Error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

/* =====================================================
 * NEW: QR FLOW  (initiate → status → finalize)
 * ===================================================== */

/**
 * POST /api/deposit/initiate
 * Body: { amount }
 * Resp: { ref, amount, address, network, expiresAtISO }
 */
router.post("/initiate", auth, async (req, res) => {
  try {
    const amount = Number(req.body?.amount || 0);
    if (!Number.isFinite(amount) || amount < 20) {
      return res.status(400).json({ message: "Min $20" });
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    const ref = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 min

    let address = null;
    let derivationIndex = null;

    // Prefer HD wallet unique address; fallback to static env address if mnemonic missing
    if (process.env.HD_MNEMONIC) {
      // allocate atomic index
      const seqDoc = await KeySeq.findOneAndUpdate(
        { _id: "hd" },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
      );
      derivationIndex = seqDoc.seq;

      const root = HDNodeWallet.fromPhrase(process.env.HD_MNEMONIC);

      // ✅ FIXED: remove leading "m/" because ethers v6 root already starts at m
      const cleanBase = (HD_BASE || "").replace(/^m\//i, "");
      const child = root.derivePath(`${cleanBase}/${derivationIndex}`);

      address = (child.address || "").toLowerCase();
    } else {
      // static fallback mode
      address = (process.env.DEPOSIT_ADDRESS || "").toLowerCase();
      if (!address) return res.status(500).json({ message: "Deposit address not configured" });
    }

    await Pending.create({
      ref,
      userId: user.userId,
      amount: r4(amount),
      address,
      derivationIndex, // null in static mode
      network: "BSC/BEP20",
      status: "pending",
      expiresAt,
    });

    return res.json({
      ref,
      amount: r4(amount),
      address,
      network: "BSC/BEP20",
      expiresAtISO: expiresAt.toISOString(),
    });
  } catch (e) {
    console.error("initiate error:", e);
    return res.status(500).json({ message: "initiate failed" });
  }
});

/**
 * GET /api/deposit/status?ref=...
 */
router.get("/status", auth, async (req, res) => {
  try {
    const { ref } = req.query;
    if (!ref) return res.status(400).json({ message: "ref required" });

    const p = await Pending.findOne({ ref, userId: req.user.userId });
    if (!p) return res.status(404).json({ message: "Not found" });

    if (p.status !== "received" && p.expiresAt < new Date()) {
      p.status = "expired";
      await p.save();
    }

    return res.json({ status: p.status, txHash: p.txHash });
  } catch (e) {
    console.error("status error:", e);
    return res.status(500).json({ message: "status failed" });
  }
});

/**
 * POST /api/deposit/finalize
 * Body: { ref }
 * Resp: same payload as /create (credit summary)
 */
router.post("/finalize", auth, async (req, res) => {
  try {
    const { ref } = req.body || {};
    if (!ref) return res.status(400).json({ message: "ref required" });

    const pending = await Pending.findOne({ ref, userId: req.user.userId });
    if (!pending) return res.status(404).json({ message: "Not found" });
    if (pending.status === "expired") {
      return res.status(400).json({ message: "Session expired. Start again." });
    }
    if (pending.status !== "received") {
      return res.status(400).json({ message: "Payment not received yet" });
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    const num = Number(pending.amount);
    const preTP = Number(user.tradePower || 0);

    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });

    const preSettle = await settleUserLots(user);

    await Deposit.create({
      userId: user.userId,
      amount: r4(num),
      network: pending.network,
      txHash: pending.txHash,
    });

    await payReferralOnDeposit(user, num, { priorDeposits });

    user.tradePower = r4(preTP + num);

    makeNewLotForDeposit(user, num, { baseTP: preTP });

    await user.save();
    await Pending.deleteOne({ _id: pending._id });

    return res.json({
      success: true,
      message: `✅ Deposit successful! +$${num.toFixed(2)} TP and a 20-day lot opened.`,
      tradePower: Number(user.tradePower.toFixed(2)),
      totalEarned: Number((user.totalEarned || 0).toFixed(2)),
      creditedOnSettle: preSettle.totalCredited,
      lastSettlement: user.lastSettlement,
      lots: (user.roiLots || []).map(lotView),
    });
  } catch (e) {
    console.error("finalize error:", e);
    return res.status(500).json({ message: "finalize failed" });
  }
});

/* =====================================================
 * History
 * ===================================================== */
router.get("/history", auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const history = await Deposit.find({ userId }).sort({ createdAt: -1 });
    return res.json({ success: true, history });
  } catch (error) {
    console.error("Deposit History Error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
