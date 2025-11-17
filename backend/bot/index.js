// backend/bot/index.js
require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const mongoose = require("mongoose");
const TgLink = require("../models/TgLink");
const TgAuthCode = require("../models/TgAuthCode");
const Bottleneck = require("bottleneck");
const axios = require("axios");

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY || "";
const BOT_BASE_URL = process.env.BOT_BASE_URL || "http://localhost:5000";
const MAX_CONTEXT = Number(process.env.MAX_CONTEXT || 6);

// REQUIRED: TELEGRAM_TOKEN + MONGO_URI
if (!TELEGRAM_TOKEN || !process.env.MONGO_URI) {
  console.error("Missing TELEGRAM_TOKEN and/or MONGO_URI — bot cannot start.");
  process.exit(1);
}

/* -------------------- Mongo -------------------- */
mongoose.connect(process.env.MONGO_URI, { keepAlive: true })
  .then(() => console.log("Mongo connected for bot"))
  .catch(e => { console.error("Mongo connect failed", e); process.exit(1); });

/* -------------------- Telegram Bot -------------------- */
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

/* -------------------- OpenAI client (optional) -------------------- */
let openai = null;
if (OPENAI_KEY) {
  try {
    // Modern OpenAI client (works with openai v4+/v6+)
    const OpenAI = require("openai");
    openai = new OpenAI({ apiKey: OPENAI_KEY });
    console.log("OpenAI client initialized");
  } catch (err) {
    console.warn("Failed to initialize OpenAI client:", err?.message || err);
    openai = null;
  }
} else {
  console.warn("OPENAI_API_KEY not set — AI replies disabled");
}

/* -------------------- Chat context helper -------------------- */
const chatContext = new Map();
function addContext(chatId, role, content) {
  if (!chatContext.has(chatId)) chatContext.set(chatId, []);
  const arr = chatContext.get(chatId);
  arr.push({ role, content });
  // keep pairs (user+assistant) roughly within MAX_CONTEXT*2 entries
  while (arr.length > MAX_CONTEXT * 2) arr.shift();
  chatContext.set(chatId, arr);
}

/* -------------------- Rate limiter -------------------- */
const limiter = new Bottleneck({ maxConcurrent: 1, minTime: 800 });

/* -------------------- Helpers -------------------- */
async function getLinkedUserId(chatId) {
  const link = await TgLink.findOne({ chatId });
  return link ? link.userId : null;
}

/* -------------------- Commands -------------------- */
bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id,
    "Welcome! To use this bot for EliteWorld features: go to your site → Profile → Connect Telegram → Generate Code → send /auth YOURCODE here."
  );
});

bot.onText(/^\/auth\s+([A-Za-z0-9\-]+)$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const code = match[1].toUpperCase();

  try {
    // Try DB verify (if bot uses the same Mongo)
    const auth = await TgAuthCode.findOne({ code, used: false, expiresAt: { $gt: new Date() } });
    if (auth) {
      await TgLink.deleteOne({ userId: auth.userId });
      await TgLink.deleteOne({ chatId });
      await TgLink.create({ userId: auth.userId, chatId });

      auth.used = true;
      await auth.save();

      return bot.sendMessage(chatId, "✅ Authenticated! Your Telegram is linked to your site account.");
    }

    // Fallback: call site API (useful when bot runs separately)
    try {
      const resp = await axios.post(`${BOT_BASE_URL}/api/telegram/verify-code`, { code, chatId }, { timeout: 5000 });
      if (resp.data && resp.data.success) {
        return bot.sendMessage(chatId, "✅ Authenticated via site API!");
      } else {
        return bot.sendMessage(chatId, resp.data.message || "Invalid or expired code.");
      }
    } catch (apiErr) {
      console.error("verify-code API error:", apiErr?.response?.data || apiErr.message || apiErr);
      return bot.sendMessage(chatId, "Verification failed (site unreachable). Contact admin.");
    }
  } catch (err) {
    console.error("auth error:", err?.response?.data || err.message || err);
    return bot.sendMessage(chatId, "Error while linking — contact admin.");
  }
});

/* -------------------- Message handler -------------------- */
bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || "";

  // ignore certain commands or non-text
  if (!text || text.startsWith("/auth") || text.startsWith("/start") || text.startsWith("/help")) return;

  const userId = await getLinkedUserId(chatId);
  if (!userId) {
    return bot.sendMessage(chatId,
      "This bot is for registered users only. Connect via your site: Profile → Connect Telegram → generate code → send /auth <CODE>."
    );
  }

  // If OpenAI not configured, provide a helpful fallback response
  if (!openai) {
    return bot.sendMessage(chatId, "AI replies are not enabled on this bot. Connect with your site for account actions.");
  }

  // Pass messages to OpenAI (via rate-limiter)
  try {
    addContext(chatId, "user", text);
    bot.sendChatAction(chatId, "typing");

    const history = chatContext.get(chatId) || [];
    // ensure a system prompt exists
    if (!history.some(m => m.role === "system")) history.unshift({ role: "system", content: "You are a helpful assistant." });

    // Use the modern client chat completions API
    const resp = await limiter.schedule(() => openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: history,
      max_tokens: 800,
      temperature: 0.7,
    }));

    // adapt to response shape
    const reply = resp?.choices?.[0]?.message?.content?.trim() || null;
    if (!reply) {
      console.warn("Empty AI reply:", JSON.stringify(resp).slice(0, 400));
      return bot.sendMessage(chatId, "No reply from AI. Try again later.");
    }

    addContext(chatId, "assistant", reply);

    // Telegram message length safety: send in chunks
    for (let i = 0; i < reply.length; i += 3500) {
      await bot.sendMessage(chatId, reply.slice(i, i + 3500));
    }
  } catch (err) {
    console.error("Bot message error:", err?.response?.data || err.message || err);
    bot.sendMessage(chatId, "Error contacting AI. Try again later.");
  }
});

/* -------------------- Graceful shutdown handling (optional) -------------------- */
process.on("SIGINT", () => {
  console.log("Shutting down bot (SIGINT)...");
  bot.stopPolling();
  process.exit(0);
});
process.on("SIGTERM", () => {
  console.log("Shutting down bot (SIGTERM)...");
  bot.stopPolling();
  process.exit(0);
});
