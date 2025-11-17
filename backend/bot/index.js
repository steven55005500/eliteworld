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
// IMPORTANT: BOT_BACKEND_URL should point to your backend (where /internal/tg-sync lives).
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
// prefer explicit BACKEND url; fallback to localhost:5000 (backend) instead of frontend port 3000
const BOT_BASE_URL = (process.env.BOT_BACKEND_URL || process.env.BOT_BASE_URL || "http://localhost:5000").replace(/\/$/, "");
const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.BOT_FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const MAX_CONTEXT = Number(process.env.MAX_CONTEXT || 6);
const BOT_INTERNAL_SECRET = (process.env.BOT_INTERNAL_SECRET || "").trim();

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
  const link = await TgLink.findOne({ chatId: String(chatId) });
  return link ? link.userId : null;
}

// ---- helper: request one-time token from server ----
async function requestOneTimeToken(tgUser) {
  const url = `${BOT_BASE_URL}/internal/tg-sync`;
  const payload = { tgUser };
  const headers = {
    Authorization: `Bearer ${BOT_INTERNAL_SECRET}`,
    "Content-Type": "application/json",
    // include alternate header too — server accepts either
    "x-bot-secret": BOT_INTERNAL_SECRET
  };

  // Try once, if network error retry one time
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const resp = await axios.post(url, payload, { headers, timeout: 6000 });
      if (resp?.data?.oneTimeToken) return resp.data.oneTimeToken;
      console.warn("requestOneTimeToken: no token in response (attempt " + attempt + ")", { status: resp?.status, data: resp?.data });
      return null;
    } catch (err) {
      const serverBody = err?.response?.data;
      console.error(`requestOneTimeToken error (attempt ${attempt}):`, serverBody || err?.message || err);
      // if client/network error and first attempt, continue to retry once
      if (attempt === 1 && (!err.response || err.code === "ECONNABORTED" || err.code === "ENOTFOUND")) {
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      return null;
    }
  }
  return null;
}

// ---- start polling safely (delete webhook first)----
(async () => {
  try {
    try {
      await bot.deleteWebHook();
      console.log("Deleted existing webhook (if any).");
    } catch (delErr) {
      console.warn("Warning: deleteWebHook failed or not supported (continuing):", delErr?.message || delErr);
    }

    await bot.startPolling();
    console.log("Bot started with polling.");
  } catch (e) {
    console.error("Failed to start polling:", (e?.response && e.response.data) || e?.message || e);
    process.exit(1);
  }
})();

// ---- listen for polling errors and handle 409 conflict gracefully ----
bot.on("polling_error", async (err) => {
  try {
    console.error("polling_error:", (err?.response && err.response.data) || err?.message || err);

    // Detect Telegram 409 conflict caused by another getUpdates client
    const is409 = err && (
      (err.code === 'ETELEGRAM' && String(err.message || "").includes('409')) ||
      (err?.response && (err.response.status === 409 || err.response.statusCode === 409))
    );

    if (is409) {
      console.error("Detected ETELEGRAM 409 Conflict — another getUpdates client is active for this token.");
      try {
        await bot.stopPolling();
        console.log("Stopped polling due to 409 conflict.");
      } catch (stopErr) {
        console.warn("Error stopping polling after 409:", stopErr?.message || stopErr);
      }
      // fail fast: exit so supervisor can restart (or operator can fix duplicate)
      setTimeout(() => process.exit(1), 300);
    }
  } catch (handlerErr) {
    console.error("Error in polling_error handler:", handlerErr);
    setTimeout(() => process.exit(1), 300);
  }
});

// ---- /start with WebApp button that includes one-time token ----
bot.onText(/\/start/, async (msg) => {
  try {
    const chatId = msg.chat.id;
    const tgUser = msg.from;

    const text = `👋 Welcome!\n\nTo connect your Telegram with your EliteWorld account:\n1. Go to your account on the website\n2. Open *Profile → Connect Telegram*\n3. Generate a code\n4. Send it here like:\n\n\`/auth ABCD-1234\`\n\nYou can also open the mini-app below to continue.`;

    const oneTimeToken = await requestOneTimeToken(tgUser);

    const webAppBase = `${FRONTEND_URL}/tg`;
    const webAppUrl = oneTimeToken
      ? `${webAppBase}?token=${encodeURIComponent(oneTimeToken)}&source=telegram`
      : `${webAppBase}?source=telegram`;

    console.log("WEBAPP URL ->", webAppUrl);

    const replyOptions = {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [
          [{ text: "Open EliteWorld (in Telegram)", web_app: { url: webAppUrl } }],
          [{ text: "Open on website", url: webAppUrl }]
        ]
      }
    };

    await bot.sendMessage(chatId, text, replyOptions);
    console.log(`/start handled for chatId=${chatId} user=${tgUser.username || tgUser.id} tokenPresent=${!!oneTimeToken}`);
  } catch (err) {
    console.error("Error in /start handler:", err?.message || err);
    try { await bot.sendMessage(msg.chat.id, "❌ Something went wrong. Try again later."); } catch(e){/* ignore */ }
  }
});

// ---- /auth CODE handler (atomic findOneAndUpdate) ---
bot.onText(/^\/auth\s+([A-Za-z0-9\-]+)$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const code = match[1].toUpperCase();

  try {
    const now = new Date();
    const auth = await TgAuthCode.findOneAndUpdate(
      { code: code, used: false, expiresAt: { $gt: now } },
      { $set: { used: true, usedAt: now } },
      { returnDocument: 'after' }
    );

    if (auth) {
      await TgLink.deleteMany({ $or: [{ userId: auth.userId }, { chatId: String(chatId) }] });
      await TgLink.create({ userId: auth.userId, chatId: String(chatId), createdAt: new Date() });

      console.log(`/auth success: linked userId=${auth.userId} chatId=${chatId}`);
      return bot.sendMessage(chatId, "✅ Telegram linked to your EliteWorld account!");
    }

    // fallback to website API verify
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

    if (!text) return;
    if (text.startsWith("/start") || text.startsWith("/auth")) return;

    const userId = await getLinkedUserId(chatId);
    if (!userId) {
      return bot.sendMessage(
        chatId,
        "❌ You are not linked.\nUse `/auth YOURCODE` after generating code from your website profile.",
        { parse_mode: "Markdown" }
      );
    }

    addContext(chatId, "user", text);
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

    for (let i = 0; i < reply.length; i += 3500) {
      const chunk = reply.slice(i, i + 3500);
      await bot.sendMessage(chatId, chunk);
    }

  } catch (err) {
    console.error("Bot message handler error:", (err?.response && err.response.data) || err?.message || err);
    try { bot.sendMessage(msg.chat.id, "❌ Error contacting AI. Try later."); } catch(e){}
  }
});
//dekha hai
// graceful handlers (unchanged)...
process.on("uncaughtException", async (err) => {
  console.error("uncaughtException:", err);
  try { await bot.stopPolling(); } catch (e) {}
  try { await mongoose.disconnect(); } catch(e){}
  process.exit(1);
});
process.on("unhandledRejection", async (reason) => {
  console.error("unhandledRejection:", reason);
  try { await bot.stopPolling(); } catch (e) {}
  try { await mongoose.disconnect(); } catch(e){}
  process.exit(1);
});
async function gracefulShutdown(signal) {
  console.log(`Received ${signal}. Shutting down... Stopping polling and closing mongo.`);
  try { await bot.stopPolling(); } catch (e) { console.warn("Error stopping polling:", e?.message || e); }
  try { await mongoose.disconnect(); } catch (e) { console.warn("Error disconnecting mongoose:", e?.message || e); }
  setTimeout(() => process.exit(0), 100);
}
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
