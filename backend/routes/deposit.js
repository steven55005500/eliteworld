// routes/deposit.js
const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const mongoose = require("mongoose");

const User = require("../models/User");
const Deposit = require("../models/Deposit");
const Pending = require("../models/Pending");
// removed HD/ethers usage for static mode
const auth = require("../middleware/auth");

const { settleUserLots, makeNewLotForDeposit, lotView } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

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
// 1) Simulate settlement only (don't mutate/save) — used for UI/creditedOnSettle display.
const preSettle = await settleUserLots(user, { dryRun: true });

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
 * Using single STATIC deposit address for all users (testing)
 * ===================================================== */

/**
 * POST /api/deposit/initiate
 * Body: { amount }
 * Resp: { ref, amount, address, network, expiresAtISO }
 */
router.post("/initiate", auth, async (req, res) => {
  try {
    const amount = Number(req.body?.amount || 0);
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ message: "Min $0" });
    }

    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    const ref = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 min

    // STATIC deposit address mode: use DEPOSIT_ADDRESS (or MASTER_SWEEP_ADDRESS) from env
    let address = (process.env.DEPOSIT_ADDRESS || process.env.MASTER_SWEEP_ADDRESS || "").toLowerCase();
    if (!address) {
      console.error("Deposit initiate: static DEPOSIT_ADDRESS / MASTER_SWEEP_ADDRESS not configured");
      return res.status(500).json({ message: "Deposit address not configured" });
    }

    // Save a pending record (derivationIndex left null for static mode)
    await Pending.create({
      ref,
      userId: user.userId,
      amount: r4(amount),
      address,
      derivationIndex: null,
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
 *
 * Checks Pending first. If Pending not found, tries Deposit by ref (finalized).
 * This prevents frontend seeing 404 after scanner finalizes and deletes Pending.
 */
router.get("/status", auth, async (req, res) => {
  try {
    const { ref } = req.query;
    if (!ref) return res.status(400).json({ message: "ref required" });

    // 1) try to find Pending for this user
    const p = await Pending.findOne({ ref, userId: req.user.userId });
    if (p) {
      if (p.status !== "received" && p.expiresAt < new Date()) {
        p.status = "expired";
        await p.save();
      }
      return res.json({ status: p.status, txHash: p.txHash || null, source: "pending" });
    }

    // 2) not pending — try to find a finalized Deposit with same ref (some deposits earlier may not have ref, but new ones will)
    const d = await Deposit.findOne({ ref, userId: req.user.userId }).lean();
    if (d) {
      return res.json({ status: "received", txHash: d.txHash || null, source: "deposit", amount: d.amount });
    }

    // 3) fallback: maybe frontend only has txHash; if provided, try to find deposit by txHash
    if (req.query.txHash) {
      const d2 = await Deposit.findOne({ txHash: req.query.txHash, userId: req.user.userId }).lean();
      if (d2) {
        return res.json({ status: "received", txHash: d2.txHash || null, source: "deposit", amount: d2.amount });
      }
    }

    return res.status(404).json({ message: "Not found" });
  } catch (e) {
    console.error("status error:", e);
    return res.status(500).json({ message: "status failed" });
  }
});

/**
 * POST /api/deposit/finalize
 * Body: { ref }
 * Resp: same payload as /create (credit summary)
 *
 * Robust: if Pending is already deleted but Deposit exists (ref), treat as success.
 */
router.post("/finalize", auth, async (req, res) => {
  try {
    const { ref } = req.body || {};
    if (!ref) return res.status(400).json({ message: "ref required" });

    // 1) find pending for this user
    const pending = await Pending.findOne({ ref, userId: req.user.userId });
    if (!pending) {
      // maybe already finalized -> try deposit by ref
      const existing = await Deposit.findOne({ ref, userId: req.user.userId }).lean();
      if (existing && existing.credited) {
        const user = await User.findOne({ userId: req.user.userId });
        return res.json({
          success: true,
          message: `✅ Deposit already finalized.`,
          tradePower: Number(user.tradePower.toFixed(2)),
          totalEarned: Number((user.totalEarned || 0).toFixed(2)),
          creditedOnSettle: 0,
          lastSettlement: user.lastSettlement,
          lots: (user?.roiLots || []).map(lotView),
        });
      }
      // if deposit exists but not credited, we fall through to error (not found)
      // optional: allow finalize by txHash if provided
      if (req.body.txHash) {
        const byTx = await Deposit.findOne({ txHash: req.body.txHash, userId: req.user.userId }).lean();
        if (byTx && byTx.credited) {
          const user = await User.findOne({ userId: req.user.userId });
          return res.json({
            success: true,
            message: `✅ Deposit already finalized.`,
            tradePower: Number(user.tradePower.toFixed(2)),
            totalEarned: Number((user.totalEarned || 0).toFixed(2)),
            creditedOnSettle: 0,
            lastSettlement: user.lastSettlement,
            lots: (user?.roiLots || []).map(lotView),
          });
        }
      }
      return res.status(404).json({ message: "Not found" });
    }

    // 2) pending exists — check state
    if (pending.status === "expired") {
      return res.status(400).json({ message: "Session expired. Start again." });
    }
    if (pending.status !== "received") {
      return res.status(400).json({ message: "Payment not received yet" });
    }

    // 3) load user
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    const num = Number(pending.amount || 0);
    const preTP = Number(user.tradePower || 0);
    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });
// only simulate settlement for UI before we credit/credit-check
const preSettle = await settleUserLots(user, { dryRun: true });

    // 4) Idempotency check — maybe txHash/ref already present (avoid double credit)
    const existingByTx = pending.txHash ? await Deposit.findOne({ txHash: pending.txHash, userId: user.userId }) : null;
    const existingByRef = await Deposit.findOne({ ref: pending.ref, userId: user.userId });

    if (existingByTx || existingByRef) {
      // If already exists and credited, return success. If exists but not credited, try to mark credited safely.
      const existing = existingByTx || existingByRef;
      if (existing.credited) {
        const freshUser = await User.findOne({ userId: user.userId });
        return res.json({
          success: true,
          message: `✅ Deposit already finalized.`,
          tradePower: Number(freshUser.tradePower.toFixed(2)),
          totalEarned: Number((freshUser.totalEarned || 0).toFixed(2)),
          creditedOnSettle: 0,
          lastSettlement: freshUser.lastSettlement,
          lots: (freshUser?.roiLots || []).map(lotView),
        });
      }

      // If found but not credited (edge-case), mark it confirmed & credit user once
      await Deposit.updateOne({ _id: existing._id }, {
        $set: {
          status: "confirmed",
          credited: true,
          creditedAt: new Date(),
          processedAt: new Date(),
          adminConfirmedBy: "scanner",
          adminConfirmedAt: new Date(),
        }
      });

      // credit user
      

      // pay referrals (best-effort)
      try { await payReferralOnDeposit(user, num, { priorDeposits }); } catch (e) { console.error("Referral error:", e); }

      // update tradePower + lots
      user.tradePower = Math.round((preTP + num) * 1e4) / 1e4;
      makeNewLotForDeposit(user, num, { baseTP: preTP });
      await user.save();

      // delete pending
      await Pending.deleteOne({ _id: pending._id });

      const freshUser = await User.findOne({ userId: user.userId });
      return res.json({
        success: true,
        message: `✅ Deposit finalized (existing record updated).`,
        tradePower: Number(freshUser.tradePower.toFixed(2)),
        totalEarned: Number((freshUser.totalEarned || 0).toFixed(2)),
        creditedOnSettle: preSettle.totalCredited,
        lastSettlement: freshUser.lastSettlement,
        lots: (freshUser?.roiLots || []).map(lotView),
      });
    }

    // 5) No existing deposit -> create and credit immediately (non-transactional hotfix)
   // बेहतर: scanner / on-chain deposits के लिये onchain + confirmed + credited
    // Create deposit record for this finalized pending — mark confirmed for admin/scanner UI,
    // but DO NOT mark credited=true here to avoid double-crediting from multiple flows.
    const created = await Deposit.create({
      userId: user.userId,
      ref: pending.ref,
      amount: Math.round((num || 0) * 1e4) / 1e4,
      network: pending.network,
      method: pending.method || "onchain",
      txHash: pending.txHash || null,
      status: "confirmed",
      credited: false,            // keep false: actual crediting should be via scanner/admin consistent path
      creditedAt: null,
      processedAt: new Date(),
      adminConfirmedBy: "scanner",
      adminConfirmedAt: new Date(),
    });



    // credit user's totalEarned
  
    // referrals (best-effort)
    try { await payReferralOnDeposit(user, num, { priorDeposits }); } catch (refErr) { console.error("payReferralOnDeposit failed:", refErr); }

    // update tradePower + create lot
    user.tradePower = Math.round((preTP + num) * 1e4) / 1e4;
    makeNewLotForDeposit(user, num, { baseTP: preTP });
    await user.save();

    // delete pending
    await Pending.deleteOne({ _id: pending._id });

    const freshUser = await User.findOne({ userId: user.userId });

    return res.json({
      success: true,
      message: `✅ Deposit successful! +$${num.toFixed(2)} TP and a 20-day lot opened.`,
      tradePower: Number(freshUser.tradePower.toFixed(2)),
      totalEarned: Number((freshUser.totalEarned || 0).toFixed(2)),
      creditedOnSettle: preSettle.totalCredited,
      lastSettlement: freshUser.lastSettlement,
      lots: (freshUser?.roiLots || []).map(lotView),
    });
  } catch (e) {
    console.error("finalize error:", e);
    return res.status(500).json({ message: "finalize failed", detail: String(e?.message || e) });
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
