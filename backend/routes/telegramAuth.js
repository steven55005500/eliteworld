// routes/telegramAuth.js
// Safer Telegram auth endpoints: generate-code, verify-code
// - Uses deleteMany + create for TgLink (avoids replaceOne surprises)
// - Validates inputs and logs useful debug info
// - Expects TgAuthCode and TgLink mongoose models to exist

const express = require("express");
const router = express.Router();
const { nanoid } = require("nanoid");
const TgAuthCode = require("../models/TgAuthCode");
const TgLink = require("../models/TgLink");
const jwt = require("jsonwebtoken");

// Simple requireAuth example — adapt to your auth system if you already have a middleware
async function requireAuth(req, res, next) {
  if (req.user) return next();

  const auth = String(req.headers.authorization || "");
  if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });

  const token = auth.slice(7).trim();
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = { _id: payload.sub }; // minimal; load actual user if you need more fields
    return next();
  } catch (err) {
    return res.status(401).json({ error: "Unauthorized" });
  }
}

/**
 * POST /api/telegram/generate-code
 * Protected: requireAuth (frontend should call this with session token)
 * Returns one-time code and expiry for the user.
 */
router.post("/generate-code", requireAuth, async (req, res) => {
  try {
    const userId = req.user && req.user._id;
    if (!userId) return res.status(400).json({ error: "missing user" });

    const code = nanoid(8).toUpperCase();
    const ttl = Number(process.env.AUTH_CODE_TTL_MIN || 10);
    const expiresAt = new Date(Date.now() + ttl * 60 * 1000);

    // cleanup old unused codes for the user
    await TgAuthCode.deleteMany({ userId, used: false });

    await TgAuthCode.create({ userId, code, expiresAt, used: false });
    return res.json({ code, expiresAt });
  } catch (err) {
    console.error("generate-code error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

/**
 * POST /api/telegram/verify-code
 * Called by bot or fallback frontend. Consumes code atomically and links user <-> chatId.
 * Body: { code: string, chatId: string|number }
 */
router.post("/verify-code", async (req, res) => {
  try {
    let { code, chatId } = req.body;
    if (!code || !chatId) return res.status(400).json({ success: false, message: "Missing code or chatId" });

    code = String(code).trim().toUpperCase();
    chatId = String(chatId).trim();

    const now = new Date();

    // Atomically find a matching unused/valid code and mark it used.
    const auth = await TgAuthCode.findOneAndUpdate(
      { code, used: false, expiresAt: { $gt: now } },
      { $set: { used: true, usedAt: now } },
      { returnDocument: "after" }
    );

    if (!auth) {
      return res.json({ success: false, message: "Invalid or expired code." });
    }

    // Safer linking: remove any existing links for this user OR this chatId, then create a single new link.
    // This avoids replaceOne upsert edge cases that may overwrite different records incorrectly.
    await TgLink.deleteMany({ $or: [{ userId: auth.userId }, { chatId }] });
    await TgLink.create({ userId: auth.userId, chatId, createdAt: new Date() });

    console.log("/api/telegram/verify-code: linked", auth.userId, "->", chatId);
    return res.json({ success: true });
  } catch (err) {
    console.error("verify-code error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
