// bot/index.js
require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const mongoose = require("mongoose");
const TgLink = require("../models/TgLink");
const TgAuthCode = require("../models/TgAuthCode");
const User = require("../models/User");
const { OpenAI } = require("openai");
const Bottleneck = require("bottleneck");
const axios = require("axios");

// ---- ENV ----
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const BOT_BASE_URL = (process.env.BOT_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const FRONTEND_URL = (process.env.FRONTEND_URL || BOT_BASE_URL).replace(/\/$/, "");
const MAX_CONTEXT = Number(process.env.MAX_CONTEXT || 6);
const BOT_INTERNAL_SECRET = process.env.BOT_INTERNAL_SECRET;

if (!TELEGRAM_TOKEN || !OPENAI_KEY || !process.env.MONGO_URI || !BOT_INTERNAL_SECRET) {
  console.error("Missing TELEGRAM_TOKEN / OPENAI_API_KEY / MONGO_URI / BOT_INTERNAL_SECRET");
  process.exit(1);
}

// ---- MONGO ----
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("Mongo connected for bot"))
  .catch(e => { console.error("Mongo connect failed", e); process.exit(1); });

// ---- BOT (safe init: do NOT immediately enable polling) ----
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: false });

// ---- OPENAI ----
const openai = new OpenAI({ apiKey: OPENAI_KEY });
console.log("OpenAI client initialized");

// ---- context memory ---
const chatContext = new Map();
function addContext(chatId, role, content) {
  if (!chatContext.has(chatId)) chatContext.set(chatId, []);
  const arr = chatContext.get(chatId);
  arr.push({ role, content });
  while (arr.length > MAX_CONTEXT * 2) arr.shift();
  chatContext.set(chatId, arr);
}

// ---- rate limiter ---
const limiter = new Bottleneck({ maxConcurrent: 1, minTime: 800 });

// ---- helper: get linked userId ---
async function getLinkedUserId(chatId) {
  const link = await TgLink.findOne({ chatId });
  return link ? link.userId : null;
}

// ---- helper: request one-time token from server ----
async function requestOneTimeToken(tgUser) {
  try {
    const resp = await axios.post(
      `${BOT_BASE_URL}/internal/tg-sync`,
      { tgUser },
      {
        headers: { 'x-bot-secret': BOT_INTERNAL_SECRET, 'content-type': 'application/json' },
        timeout: 6000
      }
    );
    if (resp?.data?.oneTimeToken) return resp.data.oneTimeToken;
    return null;
  } catch (err) {
    console.error("requestOneTimeToken error:", (err?.response && err.response.data) || err?.message || err);
    return null;
  }
}

// ---- start polling safely (delete webhook first) ----
(async () => {
  try {
    // Try to remove existing webhook (idempotent)
    try {
      // note: node-telegram-bot-api method name is deleteWebHook()
      await bot.deleteWebHook();
      console.log("Deleted existing webhook (if any).");
    } catch (delErr) {
      // log but continue — deleteWebHook sometimes errors depending on lib/version; we still attempt polling
      console.warn("Warning: deleteWebHook failed or not supported:", delErr?.message || delErr);
    }

    // Start polling explicitly
    await bot.startPolling();
    console.log("Bot started with polling.");
  } catch (e) {
    console.error("Failed to start polling:", (e?.response && e.response.data) || e?.message || e);
    // exit so supervisor can restart; prevents half-broken state
    process.exit(1);
  }
})();

// ---- listen for polling errors and log them ----
bot.on("polling_error", (err) => {
  console.error("polling_error:", (err?.response && err.response.data) || err?.message || err);
  // optionally: process.exit(1); // Uncomment to let process supervisor restart the process on polling errors
});

// ---- /start with WebApp button that includes one-time token ----
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const tgUser = msg.from;

  // Basic welcome text
  const text = `👋 Welcome!\n\nTo connect your Telegram with your EliteWorld account:\n1. Go to your account on the website\n2. Open *Profile → Connect Telegram*\n3. Generate a code\n4. Send it here like:\n\n\`/auth ABCD-1234\`\n\nYou can also open the mini-app below to continue.`;

  // Try to obtain a one-time token from backend so the webapp can auto-login
  const oneTimeToken = await requestOneTimeToken(tgUser);

  // Build URL: prefer token param if available
  const webAppBase = `${FRONTEND_URL}/tg`;
  const webAppUrl = oneTimeToken ? `${webAppBase}?token=${encodeURIComponent(oneTimeToken)}&source=telegram` : `${webAppBase}?source=telegram`;

  const replyOptions = {
    parse_mode: "Markdown",
    reply_markup: {
      inline_keyboard: [
        [{ text: "Open EliteWorld (in Telegram)", web_app: { url: webAppUrl } }],
        [{ text: "Open on website", url: webAppUrl }]
      ]
    }
  };

  try {
    await bot.sendMessage(chatId, text, replyOptions);
    console.log(`/start handled for chatId=${chatId} user=${tgUser.username || tgUser.id} tokenPresent=${!!oneTimeToken}`);
  } catch (err) {
    console.error("sendMessage /start error:", err);
    try { await bot.sendMessage(chatId, "Welcome! Use /auth CODE to link your account."); } catch(e){/* ignore */ }
  }
});

// ---- /auth CODE handler (atomic findOneAndUpdate) ---
bot.onText(/^\/auth\s+([A-Za-z0-9\-]+)$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const code = match[1].toUpperCase();

  try {
    // Atomic: find unused code and mark used
    const now = new Date();
    const auth = await TgAuthCode.findOneAndUpdate(
      { code: code, used: false, expiresAt: { $gt: now } },
      { $set: { used: true, usedAt: now } },
      { returnDocument: 'after' }
    );

    if (auth) {
      // remove existing TgLink for this userId or this chatId
      await TgLink.deleteMany({ $or: [{ userId: auth.userId }, { chatId }] });
      await TgLink.create({ userId: auth.userId, chatId, createdAt: new Date() });

      console.log(`/auth success: linked userId=${auth.userId} chatId=${chatId}`);
      return bot.sendMessage(chatId, "✅ Telegram linked to your EliteWorld account!");
    }

    // fallback to website API verify (server-level verify)
    try {
      const resp = await axios.post(
        `${BOT_BASE_URL}/api/telegram/verify-code`,
        { code, chatId },
        { timeout: 7000 }
      );

      if (resp?.data?.success) {
        console.log(`/auth fallback success for code=${code} chatId=${chatId}`);
        return bot.sendMessage(chatId, "✅ Authenticated via website API!");
      } else {
        const msgText = resp?.data?.message || "❌ Invalid or expired code.";
        console.warn(`/auth fallback failed for code=${code}: ${msgText}`);
        return bot.sendMessage(chatId, msgText);
      }
    } catch (e) {
      console.error("Auth fallback request error:", (e?.response && e.response.data) || e?.message || e);
      return bot.sendMessage(chatId, "❌ Error verifying code with website. Contact admin.");
    }
  } catch (err) {
    console.error("Auth error:", (err?.response && err.response.data) || err?.message || err);
    try { bot.sendMessage(chatId, "❌ Error verifying code. Contact admin."); } catch(e){/* ignore */ }
  }
});

// ---- main message handler (AI) ---
bot.on("message", async (msg) => {
  try {
    const chatId = msg.chat.id;
    const text = (msg.text || "").trim();

    // ignore non-text messages
    if (!text) return;
    // ignore commands handled elsewhere
    if (text.startsWith("/start") || text.startsWith("/auth")) return;

    const userId = await getLinkedUserId(chatId);
    if (!userId) {
      return bot.sendMessage(
        chatId,
        "❌ You are not linked.\nUse `/auth YOURCODE` after generating code from your website profile.",
        { parse_mode: "Markdown" }
      );
    }

    // record user message into local context
    addContext(chatId, "user", text);

    // show typing
    try { await bot.sendChatAction(chatId, "typing"); } catch(e){}

    let history = chatContext.get(chatId) || [];
    if (!history.some(m => m.role === "system")) {
      history.unshift({ role: "system", content: "You are a helpful assistant of EliteWorld." });
    }

    const response = await limiter.schedule(() =>
      openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: history,
        max_tokens: 800,
      })
    );

    const reply = response?.choices?.[0]?.message?.content?.trim();
    if (!reply) return bot.sendMessage(chatId, "⚠ AI returned no response.");

    addContext(chatId, "assistant", reply);

    // send reply in Telegram-safe chunks
    for (let i = 0; i < reply.length; i += 3500) {
      const chunk = reply.slice(i, i + 3500);
      await bot.sendMessage(chatId, chunk);
    }

  } catch (err) {
    console.error("Bot message handler error:", (err?.response && err.response.data) || err?.message || err);
    try { bot.sendMessage(msg.chat.id, "❌ Error contacting AI. Try later."); } catch(e){}
  }
});

// graceful handlers
process.on("uncaughtException", (err) => { console.error("uncaughtException:", err); process.exit(1); });
process.on("unhandledRejection", (reason) => { console.error("unhandledRejection:", reason); });
process.on("SIGINT", async () => {
  try {
    console.log("Shutting down... Stopping polling and closing mongo.");
    await bot.stopPolling();
  } catch (e) {
    console.warn("Error stopping polling:", e?.message || e);
  }
  try {
    await mongoose.disconnect();
  } catch (e) {
    console.warn("Error disconnecting mongoose:", e?.message || e);
  }
  process.exit(0);
});
