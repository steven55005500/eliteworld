require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const mongoose = require("mongoose");
const TgLink = require("../models/TgLink");
const TgAuthCode = require("../models/TgAuthCode");
const { OpenAI } = require("openai");
const Bottleneck = require("bottleneck");
const axios = require("axios");

// ---- ENV VARIABLES ----
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const BOT_BASE_URL = process.env.BOT_BASE_URL || "http://localhost:5000";
const MAX_CONTEXT = Number(process.env.MAX_CONTEXT || 6);

// ---- VALIDATE ENV ----
if (!TELEGRAM_TOKEN || !OPENAI_KEY || !process.env.MONGO_URI) {
  console.error("Missing TELEGRAM_TOKEN / OPENAI_API_KEY / MONGO_URI");
  process.exit(1);
}

// ---- CONNECT MONGO (FIXED — no keepAlive option) ----
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("Mongo connected for bot"))
  .catch(e => {
    console.error("Mongo connect failed", e);
    process.exit(1);
  });

// ---- INITIALIZE TELEGRAM BOT ----
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// ---- OPENAI (NEW API FORMAT) ----
const openai = new OpenAI({
  apiKey: OPENAI_KEY
});
console.log("OpenAI client initialized");

// ---- MEMORY FOR CHAT CONTEXT ----
const chatContext = new Map();
function addContext(chatId, role, content) {
  if (!chatContext.has(chatId)) chatContext.set(chatId, []);
  const arr = chatContext.get(chatId);
  arr.push({ role, content });

  while (arr.length > MAX_CONTEXT * 2) arr.shift();

  chatContext.set(chatId, arr);
}

// ---- RATE LIMIT (PREVENT OPENAI SPAM) ----
const limiter = new Bottleneck({ maxConcurrent: 1, minTime: 800 });

// ---- CHECK IF USER IS LINKED ----
async function getLinkedUserId(chatId) {
  const link = await TgLink.findOne({ chatId });
  return link ? link.userId : null;
}

// ---- COMMAND: /start ----
bot.onText(/\/start/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    "👋 Welcome!\n\nTo connect your Telegram with your EliteWorld account:\n1. Go to your account on the website\n2. Open **Profile → Connect Telegram**\n3. Generate a code\n4. Send it here like:\n\n`/auth ABCD-1234`"
  );
});

// ---- COMMAND: /auth CODE ----
bot.onText(/^\/auth\s+([A-Za-z0-9\-]+)$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const code = match[1].toUpperCase();

  try {
    // Check DB
    const auth = await TgAuthCode.findOne({
      code,
      used: false,
      expiresAt: { $gt: new Date() }
    });

    if (auth) {
      await TgLink.deleteOne({ userId: auth.userId });
      await TgLink.deleteOne({ chatId });

      await TgLink.create({ userId: auth.userId, chatId });

      auth.used = true;
      await auth.save();

      return bot.sendMessage(chatId, "✅ Telegram linked to your EliteWorld account!");
    }

    // Fallback: Use API verify
    const resp = await axios.post(
      `${BOT_BASE_URL}/api/telegram/verify-code`,
      { code, chatId },
      { timeout: 5000 }
    );

    if (resp.data.success) {
      return bot.sendMessage(chatId, "✅ Authenticated via website API!");
    } else {
      return bot.sendMessage(chatId, resp.data.message || "❌ Invalid or expired code.");
    }
  } catch (err) {
    console.error("Auth error:", err?.response?.data || err.message);
    bot.sendMessage(chatId, "❌ Error verifying code. Contact admin.");
  }
});

// ---- MAIN MESSAGE HANDLER ----
bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || "";

  if (!text || text.startsWith("/start") || text.startsWith("/auth")) return;

  const userId = await getLinkedUserId(chatId);
  if (!userId) {
    return bot.sendMessage(
      chatId,
      "❌ You are not linked.\nUse `/auth YOURCODE` after generating code from your website profile."
    );
  }

  try {
    addContext(chatId, "user", text);

    bot.sendChatAction(chatId, "typing");

    let history = chatContext.get(chatId) || [];
    if (!history.some(m => m.role === "system")) {
      history.unshift({
        role: "system",
        content: "You are a helpful assistant of EliteWorld."
      });
    }

    const response = await limiter.schedule(() =>
      openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: history,
        max_tokens: 800,
      })
    );

    const reply = response.choices?.[0]?.message?.content?.trim();
    if (!reply) return bot.sendMessage(chatId, "⚠ AI returned no response.");

    addContext(chatId, "assistant", reply);

    // Split long replies
    for (let i = 0; i < reply.length; i += 3500) {
      await bot.sendMessage(chatId, reply.slice(i, i + 3500));
    }

  } catch (err) {
    console.error("Bot error:", err?.response?.data || err.message);
    bot.sendMessage(chatId, "❌ Error contacting AI. Try later.");
  }
});
