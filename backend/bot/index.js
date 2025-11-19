// bot/index.js
require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const mongoose = require("mongoose");
const TgLink = require("../models/TgLink");
const TgAuthCode = require("../models/TgAuthCode");
const User = require("../models/User");
const axios = require("axios");

// ENV
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const BOT_BASE_URL = (process.env.BOT_BACKEND_URL || process.env.BOT_BASE_URL || "http://localhost:5000").replace(/\/$/, "");
const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.BOT_FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const BOT_INTERNAL_SECRET = (process.env.BOT_INTERNAL_SECRET || "").trim();
const BOT_USERNAME = process.env.BOT_USERNAME || "eliteworldtradebot"; // yaha apna bot username daal

if (!TELEGRAM_TOKEN || !process.env.MONGO_URI || !BOT_INTERNAL_SECRET) {
  console.error("Missing TELEGRAM_TOKEN / MONGO_URI / BOT_INTERNAL_SECRET");
  process.exit(1);
}

// Mongo
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("Mongo connected for bot"))
  .catch((e) => {
    console.error("Mongo connect failed", e);
    process.exit(1);
  });

// Bot (start polling false for safe startup)
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: false });

console.log("Telegram bot initialized without OpenAI (no AI chat, only flows).");

// helpers
async function getLinkedUserId(chatId) {
  const link = await TgLink.findOne({ chatId: String(chatId) });
  return link ? link.userId : null;
}

// ⭐ NEW: userId se referral code lao (referralId field se)
async function getReferralCode(userId) {
  if (!userId) return null;

  // yaha assume kiya hai TgLink.userId == User.userId (jaise "USER357055890377")
  const user = await User.findOne({ userId: String(userId) }).lean();

  // agar referralId mila, woh return karo; warna fallback: userId
  return user?.referralId || String(userId);
}

// 🔥 UPDATED: support referralCode
async function requestOneTimeToken(tgUser, referralCode) {
  const url = `${BOT_BASE_URL}/internal/tg-sync`;
  const headers = {
    "Content-Type": "application/json",
    "x-bot-secret": BOT_INTERNAL_SECRET, // MUST match backend
    Authorization: `Bearer ${BOT_INTERNAL_SECRET}`, // optional duplicate
  };

  const body = { tgUser };
  if (referralCode) {
    body.referralCode = referralCode;
  }

  try {
    const resp = await axios.post(url, body, { headers, timeout: 7000 });
    return resp?.data?.oneTimeToken || null;
  } catch (err) {
    console.error(
      "requestOneTimeToken error:",
      err?.response?.data || err.message || err
    );
    return null;
  }
}

// start polling safely (delete webhook first)
(async () => {
  try {
    try {
      await bot.deleteWebHook();
      console.log("Deleted existing webhook (if any).");
    } catch (delErr) {
      console.warn(
        "Warning: deleteWebHook failed or not supported (continuing):",
        delErr?.message || delErr
      );
    }

    await bot.startPolling();
    console.log("Bot started with polling.");
  } catch (e) {
    console.error(
      "Failed to start polling:",
      (e?.response && e.response.data) || e?.message || e
    );
    process.exit(1);
  }
})();

// polling error handler (409 detection)
bot.on("polling_error", async (err) => {
  try {
    console.error(
      "polling_error:",
      (err?.response && err.response.data) || err?.message || err
    );
    const is409 =
      err &&
      ((err.code === "ETELEGRAM" &&
        String(err.message || "").includes("409")) ||
        (err?.response &&
          (err.response.status === 409 ||
            err.response.statusCode === 409)));
    if (is409) {
      console.error(
        "Detected ETELEGRAM 409 Conflict — another getUpdates client is active for this token."
      );
      try {
        await bot.stopPolling();
        console.log("Stopped polling due to 409 conflict.");
      } catch (stopErr) {
        console.warn(
          "Error stopping polling after 409:",
          stopErr?.message || stopErr
        );
      }
      setTimeout(() => process.exit(1), 300);
    }
  } catch (handlerErr) {
    console.error("Error in polling_error handler:", handlerErr);
    setTimeout(() => process.exit(1), 300);
  }
});


// NEW: persistent reply keyboard (bottom bar, like AiEarn)
function persistentReplyKeyboard() {
  return {
    reply_markup: {
      keyboard: [
        [{ text: "🌟 Earn" }, { text: "📝 Tasks" }],
        [{ text: "🤝 Refer" }, { text: "👤 Profile" }],
        [{ text: "❓ Help" }],
      ],
      resize_keyboard: true,   // mobile pe achha fit
      is_persistent: true,     // chat me same keyboard bana rahe
    },
  };
}


// utility: main menu keyboard
function mainMenuKeyboard(oneTimeToken) {
  const webAppBase = `${FRONTEND_URL}/tg`;
  const webAppUrl = oneTimeToken
    ? `${webAppBase}?token=${encodeURIComponent(
        oneTimeToken
      )}&source=telegram`
    : `${webAppBase}?source=telegram`;
  return {
    reply_markup: {
      resize_keyboard: false,
      inline_keyboard: [
        [
          { text: "🌟 Earn", callback_data: "menu_earn" },
          { text: "📝 Tasks", callback_data: "menu_tasks" },
        ],
        [
          {
            text: "🤝 Refer",
            callback_data: "menu_refer",
          },
          {
            text: "👤 Profile",
            web_app: { url: webAppUrl },
          },
        ],
        [{ text: "❓ Help", callback_data: "menu_help" }],
      ],
    },
    parse_mode: "Markdown",
  };
}

// 🔥 UPDATED: /start handler with referral param support
// Handles: /start , /start REF-XXXX , /start ref=REF-XXXX
bot.onText(/\/start(?:\s+(.+))?/, async (msg, match) => {
  try {
    const chatId = msg.chat.id;
    const tgUser = msg.from;

    let rawParam = (match && match[1]) ? match[1].trim() : "";
    let referralCode = null;

    if (rawParam) {
      // /start REF-XXXX  OR  /start ref=REF-XXXX
      if (/^ref=/i.test(rawParam)) {
        referralCode = rawParam.split("=", 2)[1] || "";
      } else {
        referralCode = rawParam;
      }
      referralCode = referralCode.trim();
    }

    console.log(
      `/start received for chatId=${chatId}, referralCode=${referralCode || "(none)"}`
    );

    const oneTimeToken = await requestOneTimeToken(tgUser, referralCode);

    const webAppBase = `${FRONTEND_URL}/tg`;
    const webAppUrl = oneTimeToken
      ? `${webAppBase}?token=${encodeURIComponent(
          oneTimeToken
        )}&source=telegram`
      : `${webAppBase}?source=telegram`;

    const text = `👋 *Welcome to EliteWorld Bot!*\n\nUse the buttons below to open the mini-app or try quick actions.\n\nYou can also link your account via \`/auth CODE\`.`;
    const replyOptions = {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Open EliteWorld (in Telegram)",
              web_app: { url: webAppUrl },
            },
          ],
          [{ text: "Open on website", url: webAppUrl }],
        ],
      },
    };

   await bot.sendMessage(chatId, text, replyOptions);

// 1) Niche permanent reply keyboard (AiEarn style)
setTimeout(() => {
  bot.sendMessage(chatId, "Main menu:", persistentReplyKeyboard());
}, 200);

// 2) Agar chahe to upar wala inline menu bhi rakh sakta hai (optional):
// setTimeout(() => {
//   bot.sendMessage(chatId, "Inline menu:", mainMenuKeyboard(oneTimeToken));
// }, 400);

    console.log(
      `/start handled for chatId=${chatId} tokenPresent=${!!oneTimeToken}`
    );
  } catch (err) {
    console.error("Error in /start handler:", err?.message || err);
    try {
      await bot.sendMessage(
        msg.chat.id,
        "❌ Something went wrong. Try again later."
      );
    } catch (e) {
      /* ignore */
    }
  }
});

// /auth handler
bot.onText(/^\/auth\s+([A-Za-z0-9\-]+)$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const code = match[1].toUpperCase();

  try {
    const now = new Date();
    const auth = await TgAuthCode.findOneAndUpdate(
      { code: code, used: false, expiresAt: { $gt: now } },
      { $set: { used: true, usedAt: now } },
      { returnDocument: "after" }
    );

    if (auth) {
      await TgLink.deleteMany({
        $or: [{ userId: auth.userId }, { chatId: String(chatId) }],
      });
      await TgLink.create({
        userId: auth.userId,
        chatId: String(chatId),
        createdAt: new Date(),
      });
      console.log(
        `/auth success: linked userId=${auth.userId} chatId=${chatId}`
      );
      return bot.sendMessage(
        chatId,
        "✅ Telegram linked to your EliteWorld account!"
      );
    }

    // fallback API
    try {
      const resp = await axios.post(
        `${BOT_BASE_URL}/api/telegram/verify-code`,
        { code, chatId },
        { timeout: 7000 }
      );

      if (resp?.data?.success) {
        console.log(
          `/auth fallback success for code=${code} chatId=${chatId}`
        );
        return bot.sendMessage(
          chatId,
          "✅ Authenticated via website API!"
        );
      } else {
        const msgText = resp?.data?.message || "❌ Invalid or expired code.";
        console.warn(`/auth fallback failed for code=${code}: ${msgText}`);
        return bot.sendMessage(chatId, msgText);
      }
    } catch (e) {
      console.error(
        "Auth fallback request error:",
        (e?.response && e.response.data) || e?.message || e
      );
      return bot.sendMessage(
        chatId,
        "❌ Error verifying code with website. Contact admin."
      );
    }
  } catch (err) {
    console.error(
      "Auth error:",
      (err?.response && err.response.data) || err?.message || err
    );
    try {
      bot.sendMessage(chatId, "❌ Error verifying code. Contact admin.");
    } catch (e) {
      /* ignore */
    }
  }
});

// callback_query handler for inline menu actions
bot.on("callback_query", async (q) => {
  try {
    const chatId = q.message.chat.id;
    const data = q.data;

    if (data === "menu_earn") {
      const oneTimeToken = await requestOneTimeToken(q.from);
      const webApp = `${FRONTEND_URL}/tg?token=${encodeURIComponent(
        oneTimeToken || ""
      )}&source=telegram`;
      await bot.answerCallbackQuery(q.id, { text: "Opening Earn section..." });
      return bot.sendMessage(chatId, "Open Earn in the mini-app:", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "Open Earn", web_app: { url: webApp } }],
          ],
        },
      });
    }

    if (data === "menu_tasks") {
      await bot.answerCallbackQuery(q.id, { text: "Fetching tasks..." });
      try {
        const userId = await getLinkedUserId(chatId);
        if (!userId) {
          return bot.sendMessage(
            chatId,
            "❌ You are not linked. Use `/auth CODE` from your website profile."
          );
        }
        const resp = await axios.get(
          `${BOT_BASE_URL}/api/telegram/tasks?userId=${userId}`,
          { timeout: 7000 }
        );
        const tasks = resp?.data?.tasks || [];
        if (!tasks.length)
          return bot.sendMessage(
            chatId,
            "No tasks available right now. Open the app for more."
          );
        let text = `📋 *Available Tasks (${tasks.length})*\n\n`;
        tasks.slice(0, 5).forEach((t, i) => {
          text += `*${i + 1}.* ${t.title} — _${t.reward}_\n`;
        });
        text += `\nOpen the mini-app for full details.`;
        return bot.sendMessage(chatId, text, { parse_mode: "Markdown" });
      } catch (e) {
        console.warn("tasks fetch failed:", e?.message || e);
        return bot.sendMessage(
          chatId,
          "Could not fetch tasks — open the mini-app."
        );
      }
    }

   if (data === "menu_refer") {
  await bot.answerCallbackQuery(q.id, { text: "Referral info..." });

  const userId = await getLinkedUserId(chatId);
  if (!userId) {
    return bot.sendMessage(
      chatId,
      "❌ Link your account first with `/auth CODE`."
    );
  }

  // ⭐ Get referralId from User
  const referralCode = await getReferralCode(userId);

  // ⭐ Same style as FriendsPage: Telegram deep-link
  const referLink = `https://t.me/${BOT_USERNAME}?start=${encodeURIComponent(
    referralCode
  )}`;

  return bot.sendMessage(
    chatId,
    `🤝 *Your referral link:*\n${referLink}\n\nShare it to earn rewards.`,
    { parse_mode: "Markdown" }
  );
}


    if (data === "menu_help") {
      await bot.answerCallbackQuery(q.id, { text: "Help opened" });
      return bot.sendMessage(
        chatId,
        "Need help? Open the mini-app or contact support via the website."
      );
    }

    await bot.answerCallbackQuery(q.id, { text: "Unknown action." });
  } catch (err) {
    console.error("callback_query handler error:", err?.message || err);
    try {
      await bot.answerCallbackQuery(q.id, { text: "Error handling action." });
    } catch (e) {}
  }
});

// handle web_app_data (when web app sends data back to bot)
// handle web_app_data + reply keyboard buttons + fallback
bot.on("message", async (msg) => {
  try {
    const chatId = msg.chat.id;

    // 1) web_app_data from mini app
    if (msg.web_app_data && msg.web_app_data.data) {
      let payload = null;
      try {
        payload = JSON.parse(msg.web_app_data.data);
      } catch (e) {
        payload = { raw: msg.web_app_data.data };
      }
      console.log("Received web_app_data from chat", chatId, payload);

      if (payload && payload.action === "claim_reward") {
        try {
          const userId = await getLinkedUserId(chatId);
          if (!userId)
            return bot.sendMessage(
              chatId,
              "❌ You are not linked. Please link your account first."
            );

          const resp = await axios.post(
            `${BOT_BASE_URL}/api/telegram/claim`,
            { userId, rewardId: payload.id },
            { timeout: 7000 }
          );

          if (resp?.data?.success) {
            return bot.sendMessage(
              chatId,
              `✅ Reward claimed: ${resp.data?.message || "Success"}`
            );
          } else {
            return bot.sendMessage(
              chatId,
              `❌ Could not claim reward: ${resp?.data?.message || "Try again"}`
            );
          }
        } catch (e) {
          console.error("claim reward error:", e?.message || e);
          return bot.sendMessage(
            chatId,
            "❌ Error claiming reward. Try again later."
          );
        }
      }

      return bot.sendMessage(chatId, "✅ Data received. Thanks!");
    }

    // 2) ignore non-text messages
    if (!msg.text) return;

    const text = (msg.text || "").trim();

    // 3) ignore commands handled above
    if (text.startsWith("/start") || text.startsWith("/auth")) return;

    // 4) reply keyboard buttons
    if (text === "🌟 Earn") {
      const oneTimeToken = await requestOneTimeToken(msg.from);
      const webApp = `${FRONTEND_URL}/tg?token=${encodeURIComponent(
        oneTimeToken || ""
      )}&source=telegram&tab=earn`;

      return bot.sendMessage(chatId, "Open Earn in the mini-app:", {
        reply_markup: {
          inline_keyboard: [[{ text: "Open Earn", web_app: { url: webApp } }]],
        },
      });
    }

    if (text === "📝 Tasks") {
      try {
        const userId = await getLinkedUserId(chatId);
        if (!userId) {
          return bot.sendMessage(
            chatId,
            "❌ You are not linked. Use `/auth CODE` from your website profile."
          );
        }

        const resp = await axios.get(
          `${BOT_BASE_URL}/api/telegram/tasks?userId=${userId}`,
          { timeout: 7000 }
        );
        const tasks = resp?.data?.tasks || [];

        if (!tasks.length)
          return bot.sendMessage(
            chatId,
            "No tasks available right now. Open the app for more."
          );

        let out = `📋 *Available Tasks (${tasks.length})*\n\n`;
        tasks.slice(0, 5).forEach((t, i) => {
          out += `*${i + 1}.* ${t.title} — _${t.reward}_\n`;
        });
        out += `\nOpen the mini-app for full details.`;

        return bot.sendMessage(chatId, out, { parse_mode: "Markdown" });
      } catch (e) {
        console.warn("tasks fetch failed:", e?.message || e);
        return bot.sendMessage(
          chatId,
          "Could not fetch tasks — open the mini-app."
        );
      }
    }

  if (text === "🤝 Refer") {
  const userId = await getLinkedUserId(chatId);
  if (!userId) {
    return bot.sendMessage(
      chatId,
      "❌ Link your account first with `/auth CODE`."
    );
  }

  const referralCode = await getReferralCode(userId);
  const referLink = `https://t.me/${BOT_USERNAME}?start=${encodeURIComponent(
    referralCode
  )}`;

  return bot.sendMessage(
    chatId,
    `🤝 *Your referral link:*\n${referLink}\n\nShare it to earn rewards.`,
    { parse_mode: "Markdown" }
  );
}


    if (text === "👤 Profile") {
      const oneTimeToken = await requestOneTimeToken(msg.from);
      const webApp = `${FRONTEND_URL}/tg?token=${encodeURIComponent(
        oneTimeToken || ""
      )}&source=telegram`;

      return bot.sendMessage(chatId, "Open your profile:", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "Open Profile", web_app: { url: webApp } }],
          ],
        },
      });
    }

    if (text === "❓ Help") {
      return bot.sendMessage(
        chatId,
        "Need help? Open the mini-app or contact support via the website."
      );
    }

    // 5) ⭐ FALLBACK (important)
    const userId = await getLinkedUserId(chatId);
    if (!userId) {
      return bot.sendMessage(
        chatId,
        "❌ You are not linked.\nUse `/auth YOURCODE` after generating code from your website profile.",
        { parse_mode: "Markdown" }
      );
    }

    return bot.sendMessage(
      chatId,
      "✅ Your Telegram is linked with your EliteWorld account.\nUse the menu buttons below to continue."
    );
  } catch (err) {
    console.error(
      "Bot message handler error:",
      (err?.response && err.response.data) || err?.message || err
    );
    try {
      bot.sendMessage(msg.chat.id, "❌ Error processing your message. Try later.");
    } catch (e) {}
  }
});


// graceful shutdown handlers
process.on("uncaughtException", async (err) => {
  console.error("uncaughtException:", err);
  try {
    await bot.stopPolling();
  } catch (e) {}
  try {
    await mongoose.disconnect();
  } catch (e) {}
  process.exit(1);
});

process.on("unhandledRejection", async (reason) => {
  console.error("unhandledRejection:", reason);
  try {
    await bot.stopPolling();
  } catch (e) {}
  try {
    await mongoose.disconnect();
  } catch (e) {}
  process.exit(1);
});

async function gracefulShutdown(signal) {
  console.log(
    `Received ${signal}. Shutting down... Stopping polling and closing mongo.`
  );
  try {
    await bot.stopPolling();
  } catch (e) {
    console.warn("Error stopping polling:", e?.message || e);
  }
  try {
    await mongoose.disconnect();
  } catch (e) {
    console.warn("Error disconnecting mongoose:", e?.message || e);
  }
  setTimeout(() => process.exit(0), 100);
}
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
