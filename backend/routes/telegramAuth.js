// routes/telegramAuth.js
const express = require("express");
const router = express.Router();
const { nanoid } = require("nanoid");
const TgAuthCode = require("../models/TgAuthCode");
const TgLink = require("../models/TgLink");
const jwt = require("jsonwebtoken"); // optional, for example requireAuth below

/* -------------------------
   Example requireAuth middleware
   If you already populate req.user via a global auth middleware, remove this.
   This example reads Authorization: Bearer <token> and verifies with JWT_SECRET.
   Adapt to your auth system.
------------------------- */
async function requireAuth(req, res, next) {
  if (req.user) return next();

  const auth = String(req.headers.authorization || "");
  if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });

  const token = auth.slice(7).trim();
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // payload.sub or your user identifier — load user from DB if you need full object
    // e.g. req.user = await User.findOne({ userId: payload.sub });
    req.user = { _id: payload.sub }; // minimal; replace with actual user object
    return next();
  } catch (err) {
    return res.status(401).json({ error: "Unauthorized" });
  }
}

/* -------------------------
   POST /api/telegram/generate-code
   User must be logged in (requireAuth)
------------------------- */
router.post("/generate-code", requireAuth, async (req, res) => {
  try {
    const userId = req.user._id;
    if (!userId) return res.status(400).json({ error: "missing user" });

    const code = nanoid(8).toUpperCase();
    const ttl = Number(process.env.AUTH_CODE_TTL_MIN || 10);
    const expiresAt = new Date(Date.now() + ttl * 60 * 1000);

    // remove old unused codes for the user (cleanup)
    await TgAuthCode.deleteMany({ userId, used: false });

    await TgAuthCode.create({ userId, code, expiresAt, used: false });
    return res.json({ code, expiresAt });
  } catch (err) {
    console.error("generate-code error:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

/* -------------------------
   POST /api/telegram/verify-code
   Called by the bot (or the frontend fallback). Consumes code atomically.
------------------------- */
router.post("/verify-code", async (req, res) => {
  try {
    let { code, chatId } = req.body;
    if (!code || !chatId) return res.status(400).json({ success: false, message: "Missing code or chatId" });

    code = String(code).trim().toUpperCase();

    const now = new Date();

    // Atomically find a matching unused/valid code and mark it used.
    // returnOriginal: false to get the post-update document
    const auth = await TgAuthCode.findOneAndUpdate(
      { code, used: false, expiresAt: { $gt: now } },
      { $set: { used: true, usedAt: now } },
      { returnDocument: "after" } // mongoose v6 option
    );

    if (!auth) {
      return res.json({ success: false, message: "Invalid or expired code." });
    }

    // Atomically ensure one mapping per user & chat: replace any existing link for this user/chat
    // Use replaceOne with upsert to create a single doc (or update existing).
    await TgLink.replaceOne(
      { $or: [{ userId: auth.userId }, { chatId }] },
      { userId: auth.userId, chatId, createdAt: new Date() },
      { upsert: true }
    );

    console.log("/api/telegram/verify-code: linked", auth.userId, "->", chatId);
    return res.json({ success: true });
  } catch (err) {
    console.error("verify-code error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;
