const express = require("express");
const router = express.Router();
const { nanoid } = require("nanoid");
const TgAuthCode = require("../models/TgAuthCode");
const TgLink = require("../models/TgLink");

// requireAuth middleware - adapt to your auth system
function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  next();
}

// POST /api/telegram/generate-code  (user must be logged in)
router.post("/generate-code", requireAuth, async (req, res) => {
  try {
    const userId = req.user._id;
    const code = nanoid(8).toUpperCase();
    const ttl = Number(process.env.AUTH_CODE_TTL_MIN || 10);
    const expiresAt = new Date(Date.now() + ttl * 60 * 1000);

    // remove old unused codes for the user
    await TgAuthCode.deleteMany({ userId, used: false });

    await TgAuthCode.create({ userId, code, expiresAt, used: false });
    return res.json({ code, expiresAt });
  } catch (err) {
    console.error("generate-code error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

// POST /api/telegram/verify-code  (bot may call this if bot hosted separately)
router.post("/verify-code", async (req, res) => {
  try {
    const { code, chatId } = req.body;
    if (!code || !chatId) return res.status(400).json({ success: false, message: "Missing code or chatId" });

    const auth = await TgAuthCode.findOne({ code: code.toUpperCase(), used: false, expiresAt: { $gt: new Date() } });
    if (!auth) return res.json({ success: false, message: "Invalid or expired code." });

    // enforce one mapping per user & chat
    await TgLink.deleteOne({ userId: auth.userId });
    await TgLink.deleteOne({ chatId });

    await TgLink.create({ userId: auth.userId, chatId });

    auth.used = true;
    await auth.save();

    return res.json({ success: true });
  } catch (err) {
    console.error("verify-code error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
