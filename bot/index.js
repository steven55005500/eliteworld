require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const mongoose = require("mongoose");
const TgLink = require("../models/TgLink");
const TgAuthCode = require("../models/TgAuthCode");
const { Configuration, OpenAIApi } = require("openai");
const Bottleneck = require("bottleneck");
const axios = require("axios");

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const BOT_BASE_URL = process.env.BOT_BASE_URL || "http://localhost:5000";
const MAX_CONTEXT = Number(process.env.MAX_CONTEXT || 6);

if (!TELEGRAM_TOKEN || !OPENAI_KEY || !process.env.MONGO_URI) {
  console.error("Missing TELEGRAM_TOKEN / OPENAI_API_KEY / MONGO_URI");
  process.exit(1);
}

mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("Mongo connected for bot"))
  .catch(e => { console.error("Mongo connect failed", e); process.exit(1); });

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const openai = new OpenAIApi(new Configuration({ apiKey: OPENAI_KEY }));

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
    // Try DB verify (same DB)
    const auth = await TgAuthCode.findOne({ code, used: false, expiresAt: { $gt: new Date() } });
    if (auth) {
      await TgLink.deleteOne({ userId: auth.userId });
      await TgLink.deleteOne({ chatId });
      await TgLink.create({ userId: auth.userId, chatId });

      auth.used = true;
      await auth.save();

      return bot.sendMessage(chatId, "✅ Authenticated! Your Telegram is linked to your site account.");
    }

    // Fallback: ask site to verify (if bot runs on different machine)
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

  // Pass messages to OpenAI
  try {
    addContext(chatId, "user", text);
    bot.sendChatAction(chatId, "typing");

    const history = chatContext.get(chatId) || [];
    if (!history.some(m => m.role === "system")) history.unshift({ role: "system", content: "You are a helpful assistant." });

    const resp = await limiter.schedule(() => openai.createChatCompletion({
      model: "gpt-4o-mini",
      messages: history,
      max_tokens: 800,
      temperature: 0.7,
    }));

    const reply = resp.data.choices?.[0]?.message?.content?.trim();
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
