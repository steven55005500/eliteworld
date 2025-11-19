// backend/routes/auth.js
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const router = express.Router();
const User = require("../models/User");
const TgLink = require("../models/TgLink"); // 👈 NEW: to map telegram chat -> user
const auth = require("../middleware/auth");

const { getROI, settleUserLots } = require("../utils/roiLots");

const isProd = process.env.NODE_ENV === "production";

if (!process.env.JWT_SECRET) console.warn("⚠️ JWT_SECRET is not set.");
if (!process.env.REFRESH_SECRET) console.warn("⚠️ REFRESH_SECRET is not set.");
if (!process.env.TELEGRAM_TOKEN) console.warn("⚠️ TELEGRAM_TOKEN is not set (required for Telegram WebApp login).");

/**
 * Helpers
 */
function signAccess(user) {
  return jwt.sign(
    { userId: user.userId, id: user._id },
    process.env.JWT_SECRET,
    { expiresIn: "15m" }
  );
}
function signRefresh(user) {
  return jwt.sign(
    { userId: user.userId },
    process.env.REFRESH_SECRET,
    { expiresIn: "7d" }
  );
}
function setRefreshCookie(res, token) {
  // Ensure cookie options match what we expect to clear later
  const cookieOpts = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };

  // Optional: allow overriding cookie domain for cross-subdomain setups
  if (process.env.COOKIE_DOMAIN) {
    cookieOpts.domain = process.env.COOKIE_DOMAIN;
  }

  res.cookie("refresh_token", token, cookieOpts);
  console.log(
    "setRefreshCookie: sent refresh_token cookie (secure=%s, domain=%s, path=%s)",
    isProd,
    process.env.COOKIE_DOMAIN || "(none)",
    cookieOpts.path
  );
}

/* -------------------- REGISTER -------------------- */
router.post("/register", async (req, res) => {
  try {
    let { name, email, mobile, password, sponsorId } = req.body;
    if (!name || !email || !mobile || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    email = String(email).trim().toLowerCase();
    mobile = String(mobile).trim();

    const existing = await User.findOne({ $or: [{ email }, { mobile }] });
    if (existing) {
      return res.status(400).json({ message: "Email or mobile already registered" });
    }

    if (sponsorId) {
      const sponsor = await User.findOne({ userId: sponsorId });
      if (!sponsor) return res.status(400).json({ message: "Invalid sponsorId" });
    }

    let userId;
    while (true) {
      const id = Math.floor(100000 + Math.random() * 900000).toString();
      const exists = await User.findOne({ userId: id });
      if (!exists) { userId = id; break; }
    }

    // Use 12 salt rounds (stronger) — change to 10 if CPU / performance is a concern
    const hashedPassword = await bcrypt.hash(password, 12);

    let referralId;
    while (true) {
      const cand = `REF${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
      const exists = await User.findOne({ referralId: cand });
      if (!exists) { referralId = cand; break; }
    }

    const user = await User.create({
      name, email, mobile,
      password: hashedPassword,
      userId,
      sponsorId: sponsorId || null,
      referralId,
    });

    return res.json({
      success: true,
      message: "Registration successful",
      user: {
        userId: user.userId,
        name: user.name,
        email: user.email,
        referralId: user.referralId,
      },
    });

  } catch (err) {
    console.error("Register error:", err);
    if (err && err.code === 11000) {
      return res.status(400).json({ message: "Duplicate value: email/mobile/referralId already exists" });
    }
    return res.status(500).json({ message: "Server error" });
  }
});

/* -------------------- LOGIN -------------------- */
router.post("/login", async (req, res) => {
  try {
    const { userId, password } = req.body;
    if (!userId || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const user = await User.findOne({ userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ message: "Invalid password" });

    if (!process.env.JWT_SECRET || !process.env.REFRESH_SECRET) {
      console.error("Login: JWT_SECRET or REFRESH_SECRET missing in env");
      return res.status(500).json({ message: "Server misconfiguration: JWT/REFRESH secret missing" });
    }

    // Update derived fields
    user.dailyROI = getROI(user.tradePower || 0);
    await user.save();

    const accessToken = signAccess(user);
    const refreshToken = signRefresh(user);
    setRefreshCookie(res, refreshToken);

    // Return both accessToken and token for widest frontend compatibility
    return res.json({
      success: true,
      message: "Login successful",
      user: {
        name: user.name,
        email: user.email,
        userId: user.userId,
        referralId: user.referralId,
      },
      accessToken,
      token: accessToken,
    });

  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

/* -------------------- REFRESH -------------------- */
router.post("/refresh", async (req, res) => {
  try {
    const token = req.cookies?.refresh_token;
    if (!token) return res.status(401).json({ code: "NO_REFRESH", message: "No refresh token" });

    let payload;
    try {
      payload = jwt.verify(token, process.env.REFRESH_SECRET);
    } catch (e) {
      const code = e.name === "TokenExpiredError" ? "REFRESH_EXPIRED" : "REFRESH_INVALID";
      return res.status(401).json({ code, message: "Refresh failed" });
    }

    const user = await User.findOne(
      { userId: payload.userId },
      { _id: 1, userId: 1, role: 1, name: 1 }
    );
    if (!user) return res.status(401).json({ code: "REFRESH_INVALID", message: "User not found" });

    // rotate refresh token
    const newRefresh = signRefresh(user);
    setRefreshCookie(res, newRefresh);

    const accessToken = signAccess(user);
    return res.json({ accessToken });
  } catch (err) {
    console.error("Refresh error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

/* -------------------- LOGOUT -------------------- */
router.post("/logout", (req, res) => {
  // Clear cookie at the same path and with same properties used when setting it.
  const clearOpts = {
    path: "/",
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
  };
  if (process.env.COOKIE_DOMAIN) clearOpts.domain = process.env.COOKIE_DOMAIN;

  res.clearCookie("refresh_token", clearOpts);
  res.json({ ok: true });
});

/* -------------------- CURRENT USER / SNAPSHOT -------------------- */
router.get("/me", auth, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    await settleUserLots(user);

    const dailyROI = getROI(user.tradePower || 0);
    const tradePower = Number((user.tradePower || 0).toFixed(4));
    const totalEarned = Number((user.totalEarned || 0).toFixed(4));
    const dailyEarn = Number(((tradePower * dailyROI) / 100).toFixed(4));

    return res.json({
      user: {
        userId: user.userId,
        name: user.name,
        referralId: user.referralId,
        tradePower,
        totalEarned,
        youEarn: totalEarned,
        dailyEarn,
        dailyROI,
        roiDaysUsed: user.roiDaysCount || 0,
        roiDaysLeft: Math.max(
          0,
          (user.maxROIDays ?? 20) - (user.roiDaysCount ?? 0)
        ),
        roiDaysMax: user.maxROIDays ?? 20,
        lastSettlement: user.lastSettlement || null,
        lastROISettledOn: user.lastSettlement || null,
        lots: (user.roiLots || []).map((l) => ({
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

/* -------------------- TELEGRAM WEBAPP LOGIN (for /tg.html without token) -------------------- */

// Verify Telegram WebApp initData (from official docs)
function verifyTelegramInitData(initData) {
  const botToken = process.env.TELEGRAM_TOKEN;
  if (!botToken) {
    console.error("verifyTelegramInitData: TELEGRAM_TOKEN missing");
    return null;
  }

  const urlParams = new URLSearchParams(initData);
  const hash = urlParams.get("hash");
  if (!hash) return null;

  urlParams.delete("hash");

  const dataCheckString = Array.from(urlParams.entries())
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  const computedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (computedHash !== hash) {
    console.warn("verifyTelegramInitData: hash mismatch");
    return null;
  }

  return Object.fromEntries(urlParams.entries());
}

/**
 * POST /auth/telegram-webapp-login
 * Body: { initData: string }
 *
 * Used by public/tg.html when:
 *  - URL me token nahi hai
 *  - But inside Telegram WebApp context (menu button / official mini app)
 *
 * Flow:
 *  - verify Telegram signature
 *  - parsed.user.id se TgLink me chatId match karo
 *  - userId se User fetch, JWT + refresh cookie generate
 */
router.post("/telegram-webapp-login", async (req, res) => {
  try {
    const { initData } = req.body || {};
    if (!initData) {
      return res
        .status(400)
        .json({ success: false, message: "initData missing" });
    }

    const parsed = verifyTelegramInitData(initData);
    if (!parsed) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid Telegram signature" });
    }

    let tgUser = {};
    try {
      tgUser = parsed.user ? JSON.parse(parsed.user) : {};
    } catch (e) {
      console.warn("telegram-webapp-login: failed to parse user JSON", e);
      tgUser = {};
    }

    if (!tgUser.id) {
      return res
        .status(400)
        .json({ success: false, message: "No Telegram user id" });
    }

    // chatId for private chat == user id, aur ham TgLink me chatId store kar rahe hain
    const chatIdStr = String(tgUser.id);
    const link = await TgLink.findOne({ chatId: chatIdStr });
    if (!link) {
      return res.status(403).json({
        success: false,
        message:
          "No EliteWorld account linked. Please link using /auth CODE in the bot.",
      });
    }

    const user = await User.findOne({ userId: link.userId });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Linked EliteWorld user not found.",
      });
    }

    if (!process.env.JWT_SECRET || !process.env.REFRESH_SECRET) {
      console.error(
        "telegram-webapp-login: JWT_SECRET or REFRESH_SECRET missing"
      );
      return res
        .status(500)
        .json({ success: false, message: "Server misconfiguration" });
    }

    // Optional: update ROI fields same as login
    user.dailyROI = getROI(user.tradePower || 0);
    await user.save();

    const accessToken = signAccess(user);
    const refreshToken = signRefresh(user);
    setRefreshCookie(res, refreshToken);

    return res.json({
      success: true,
      message: "Telegram WebApp login successful",
      user: {
        name: user.name,
        email: user.email,
        userId: user.userId,
        referralId: user.referralId,
      },
      accessToken,
      token: accessToken,
    });
  } catch (e) {
    console.error("telegram-webapp-login error:", e);
    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
});

module.exports = router;
