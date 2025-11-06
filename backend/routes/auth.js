// routes/auth.js
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const router = express.Router();
const User = require("../models/User");
const auth = require("../middleware/auth");

// ✅ Lot-based ROI helpers
const { getROI, settleUserLots } = require("../utils/roiLots");

// ✅ JWT secret sanity
if (!process.env.JWT_SECRET) {
  console.warn("⚠️ JWT_SECRET is not set. Set it in environment variables.");
}

/* -------------------- REGISTER -------------------- */
router.post("/register", async (req, res) => {
  try {
    let { name, email, mobile, password, sponsorId } = req.body;

    if (!name || !email || !mobile || !password) {
      return res.status(400).json({ msg: "All fields are required" });
    }

    email = String(email).trim().toLowerCase();
    mobile = String(mobile).trim();

    // Check duplicates
    const existing = await User.findOne({ $or: [{ email }, { mobile }] });
    if (existing) {
      return res.status(400).json({ msg: "Email or mobile already registered" });
    }

    // Optional sponsor check
    if (sponsorId) {
      const sponsor = await User.findOne({ userId: sponsorId });
      if (!sponsor) return res.status(400).json({ msg: "Invalid sponsorId" });
    }

    // Unique userId (6-digit)
    let userId;
    while (true) {
      const id = Math.floor(100000 + Math.random() * 900000).toString();
      const exists = await User.findOne({ userId: id });
      if (!exists) { userId = id; break; }
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Unique referralId
    let referralId;
    while (true) {
      const cand = `REF${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
      const exists = await User.findOne({ referralId: cand });
      if (!exists) { referralId = cand; break; }
    }

    // Create user (lot-based fields have schema defaults)
    const user = await User.create({
      name, email, mobile,
      password: hashedPassword,
      userId,
      sponsorId: sponsorId || null,
      referralId,
      // tradePower: 0, totalEarned: 0, dailyROI default in schema
      // roiLots: [], roiDaysCount/maxROIDays default in schema
    });

    return res.json({
      success: true,
      msg: "Registration successful",
      user: { userId: user.userId, name: user.name, email: user.email },
    });
  } catch (err) {
    console.error("Register error:", err);
    if (err && err.code === 11000) {
      return res.status(400).json({ msg: "Duplicate value: email/mobile/referralId already exists" });
    }
    return res.status(500).json({ msg: "Server error" });
  }
});

/* -------------------- LOGIN -------------------- */
router.post("/login", async (req, res) => {
  try {
    const { userId, password } = req.body;
    if (!userId || !password) {
      return res.status(400).json({ msg: "All fields are required" });
    }

    const user = await User.findOne({ userId });
    if (!user) return res.status(400).json({ msg: "User not found" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ msg: "Invalid password" });

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ msg: "Server misconfiguration: JWT secret missing" });
    }

    // Keep display ROI in sync with current TP
    user.dailyROI = getROI(user.tradePower || 0);
    await user.save();

    const token = jwt.sign(
      { userId: user.userId, id: user._id },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    return res.json({
      success: true,
      msg: "Login successful",
      user: {
        name: user.name,
        email: user.email,
        userId: user.userId,
      },
      token,
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ msg: "Server error" });
  }
});

/* -------------------- CURRENT USER / SNAPSHOT -------------------- */
// GET /api/auth/me
/* -------------------- CURRENT USER / SNAPSHOT -------------------- */
// GET /api/auth/me
router.get("/me", auth, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    // Lot-based: settle missed days across lots before snapshot
    await settleUserLots(user);

    // Recompute display ROI slab
    const dailyROI = getROI(user.tradePower || 0);
    const tradePower = Number((user.tradePower || 0).toFixed(4));
    const totalEarned = Number((user.totalEarned || 0).toFixed(4));
    const dailyEarn = Number(((tradePower * dailyROI) / 100).toFixed(4));

    return res.json({
      user: {
        userId: user.userId,
        name: user.name,

        // balances
        tradePower,
        totalEarned,             // ⬅️ added for compatibility (Withdraw page reads this)
        youEarn: totalEarned,    // ⬅️ keep alias so old UI still works
        dailyEarn,               // ⬅️ convenience for TopBar/ROI card
        dailyROI,                // derived slab %

        // ROI progress mirrors (lot aggregate)
        roiDaysUsed: user.roiDaysCount || 0,
        roiDaysLeft: Math.max(0, (user.maxROIDays ?? 20) - (user.roiDaysCount ?? 0)),
        roiDaysMax: user.maxROIDays ?? 20,

        // timestamps
        lastSettlement: user.lastSettlement || null,   // plain name
        lastROISettledOn: user.lastSettlement || null, // alias used by some UIs

        // optional: expose lots to UI (read-only)
        lots: (user.roiLots || []).map(l => ({
          id: String(l._id || ""),
          amount: Number((l.amount || 0).toFixed(4)),
          roi: Number(l.snapshotROI || 0),
          daysUsed: Number(l.daysCredited || 0),
          daysLeft: Math.max(0, (l.maxDays || 20) - (l.daysCredited || 0)),
          startedAt: l.startedAt,
          lastSettled: l.lastSettled,
          closed: !!l.closed,
        })),
      },
    });
  } catch (e) {
    console.error("Auth /me error:", e);
    return res.status(500).json({ message: "Server error" });
  }
});


module.exports = router;
