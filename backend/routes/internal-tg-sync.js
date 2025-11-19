// routes/internal-tg-sync.js
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const mongoose = require('mongoose');

const User = require('../models/User');
const TgLink = require('../models/TgLink');

// Expect BOT_INTERNAL_SECRET in env
const BOT_INTERNAL_SECRET = (process.env.BOT_INTERNAL_SECRET || '').trim();
if (!BOT_INTERNAL_SECRET) {
  console.error('Missing BOT_INTERNAL_SECRET in env for internal/tg-sync route');
}

// helper: make a simple one-time token (opaque)
function makeOneTimeToken() {
  return crypto.randomBytes(32).toString('hex');
}

// middleware: authenticate bot request
function authenticateBot(req, res, next) {
  try {
    // Accept either Authorization: Bearer <secret> OR x-bot-secret header OR custom header
    const authHeader = (req.get('Authorization') || '').trim();
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const headerSecret = (req.get('x-bot-secret') || '').trim();
    const match = (bearer === BOT_INTERNAL_SECRET) || (headerSecret === BOT_INTERNAL_SECRET);
    if (!match) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'unauthorized' });
  }
}

router.post('/tg-sync', authenticateBot, async (req, res) => {
  try {
    const tgUser = req.body.tgUser || req.body.tg || null;
    // tolerate different shapes, but require an id
    if (!tgUser || (typeof tgUser.id === 'undefined' || tgUser.id === null)) {
      console.warn('/internal/tg-sync - invalid payload', req.body);
      return res.status(400).json({ error: 'invalid payload: missing tgUser.id' });
    }

    // normalize fields
    const tgId = String(tgUser.id);
    const chatId = String(tgUser.chatId || tgUser.id); // if chatId explicitly provided, prefer it
    const username = tgUser.username || null;
    const first_name = tgUser.first_name || tgUser.firstName || null;
    const last_name = tgUser.last_name || tgUser.lastName || null;
    const displayName = `${first_name || ''} ${last_name || ''}`.trim() || username || null;

    console.log('internal/tg-sync called for tgId=', tgId, 'username=', username);

    // 1) Ensure User record (upsert on tgId). Use Number if you prefer numeric key, here we store as String.
    const user = await User.findOneAndUpdate(
      { tgId },
      {
        $set: {
          username,
          lastSeenAt: new Date()
        },
        $setOnInsert: {
          name: displayName,
          tgId,
          createdAt: new Date()
        }
      },
      { upsert: true, returnDocument: 'after' }
    );

    // 2) Ensure TgLink record (upsert on chatId). This links chat <-> user
    // If your TgLink uses chatId as string, keep String. If it uses Number adjust accordingly.
    const link = await TgLink.findOneAndUpdate(
      { chatId },
      {
        $set: {
          userId: String(user._id),
          updatedAt: new Date()
        },
        $setOnInsert: {
          createdAt: new Date()
        }
      },
      { upsert: true, returnDocument: 'after' }
    );

    // 3) Build and return a one-time token (opaque). Backend may instead create JWT — change if needed.
    // We return token + small debug info for the bot (avoid leaking sensitive data).
    const oneTimeToken = makeOneTimeToken();

    // Optional: persist token somewhere if you want to verify it later (e.g., TgAuthToken collection).
    // For now we just return it. If your frontend expects a token that the webapp uses to call backend,
    // you'll need to store it tied to userId and expire it after short duration.

    console.log('internal/tg-sync done: userId=%s chatId=%s linkId=%s tokenPresent=%s', String(user._id), chatId, String(link._id), !!oneTimeToken);

    return res.json({
      oneTimeToken,
      userId: String(user._id),
      linked: true
    });
  } catch (err) {
    console.error('internal/tg-sync error:', err && (err.stack || err.message || err));
    return res.status(500).json({ error: 'internal_error' });
  }
});

module.exports = router;
