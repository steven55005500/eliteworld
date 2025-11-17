// bot/index.js
require("dotenv").config();

const TelegramBot = require("node-telegram-bot-api");
const mongoose = require("mongoose");
const TgLink = require("../models/TgLink");
const TgAuthCode = require("../models/TgAuthCode");
const OpenAI = require("openai"); // <-- new SDK
const Bottleneck = require("bottleneck");
const axios = require("axios");

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const BOT_BASE_URL = process.env.BOT_BASE_URL || "http://localhost:5000";
const MAX_CONTEXT = Number(process.env.MAX_CONTEXT || 6);

if (!TELEGRAM_TOKEN || !OPENAI_KEY || !process.env.MONGO_URI) {
  console.error("Missing TELEGRAM_TOKEN / OPENAI_API_KEY / MONGO_URI");
  console.error("ENV DEBUG:", {
    TELEGRAM_TOKEN: !!TELEGRAM_TOKEN,
    OPENAI_KEY: !!OPENAI_KEY,
    MONGO_URI: !!process.env.MONGO_URI,
  });
  process.exit(1);
}

// connect mongo
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("Mongo connected for bot"))
  .catch(e => { console.error("Mongo connect failed", e); process.exit(1); });

// create OpenAI client with new SDK
const client = new OpenAI({ apiKey: OPENAI_KEY });

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

const chatContext = new Map();
function addContext(chatId, role, content) {
  if (!chatContext.has(chatId)) chatContext.set(chatId, []);
  const arr = chatContext.get(chatId);
  arr.push({ role, content });
  while (arr.length > MAX_CONTEXT * 2) arr.shift();
  chatContext.set(chatId, arr);
}

const limiter = new Bottleneck({ maxConcurrent: 1, minTime: 800 });

async function getLinkedUserId(chatId) {
  const link = await TgLink.findOne({ chatId });
  return link ? link.userId : null;
}

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id,
    "Welcome! To use this bot for EliteWorld features: go to your site → Profile → Connect Telegram → Generate Code → send /auth YOURCODE here."
  );
});

bot.onText(/^\/auth\s+([A-Za-z0-9\-]+)$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const code = match[1].toUpperCase();

  try {
    const auth = await TgAuthCode.findOne({ code, used: false, expiresAt: { $gt: new Date() } });
    if (auth) {
      await TgLink.deleteOne({ userId: auth.userId });
      await TgLink.deleteOne({ chatId });
      await TgLink.create({ userId: auth.userId, chatId });

      auth.used = true;
      await auth.save();

      return bot.sendMessage(chatId, "✅ Authenticated! Your Telegram is linked to your site account.");
    }

    const resp = await axios.post(`${BOT_BASE_URL}/api/telegram/verify-code`, { code, chatId }, { timeout: 5000 });
    if (resp.data && resp.data.success) {
      return bot.sendMessage(chatId, "✅ Authenticated via site API!");
    } else {
      return bot.sendMessage(chatId, resp.data.message || "Invalid or expired code.");
    }
  } catch (err) {
    console.error("auth error:", err?.response?.data || err.message || err);
    return bot.sendMessage(chatId, "Error while linking — contact admin.");
  }
});

// main message handler (only for linked users)
bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || "";

  // allow commands through
  if (!text || text.startsWith("/auth") || text.startsWith("/start") || text.startsWith("/help")) return;

  const userId = await getLinkedUserId(chatId);
  if (!userId) {
    return bot.sendMessage(chatId,
      "This bot is for registered users only. Connect via your site: Profile → Connect Telegram → generate code → send /auth <CODE>."
    );
  }

  try {
    addContext(chatId, "user", text);
    bot.sendChatAction(chatId, "typing");

    const history = chatContext.get(chatId) || [];
    // ensure a system prompt exists
    if (!history.some(m => m.role === "system")) history.unshift({ role: "system", content: "You are a helpful assistant." });

    // Convert your history array to the format expected by the new SDK chat/completions call:
    const messages = history.map(m => {
      // older code used roles: system/user/assistant — map directly
      return { role: m.role, content: m.content };
    });

    // Use limiter to avoid rate issues
    const resp = await limiter.schedule(() =>
      client.chat.completions.create({
        model: "gpt-4o-mini", // keep your chosen model; change if required
        messages,
        max_tokens: 800,
        temperature: 0.7,
      })
    );

    // New SDK returns choices[0].message.content
    const reply = resp.choices?.[0]?.message?.content?.trim();
    if (!reply) return bot.sendMessage(chatId, "No reply from AI. Try again.");

    addContext(chatId, "assistant", reply);

    for (let i = 0; i < reply.length; i += 3500) {
      await bot.sendMessage(chatId, reply.slice(i, i + 3500));
    }
  } catch (err) {
    console.error("Bot message error:", err?.response?.data || err.message || err);
    bot.sendMessage(chatId, "Error contacting AI. Try again later.");
  }
});
