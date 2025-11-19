// server.js (updated - safe /internal/tg-sync + consume-token + improved logs)
require("dotenv").config({ override: true });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

const TgLink = require("./models/TgLink");
const TgAuthCode = require("./models/TgAuthCode");
const User = require("./models/User");

const app = express();

/* -------------------- Config -------------------- */
const APP_PORT = Number((process.env.PORT || "5000").trim());
const RAW_URI = (process.env.MONGO_URI || "mongodb://localhost:27017/eliteworld").trim();

// CORS origins from env
const rawCors = (process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || "https://eliteworld.vercel.app").trim();
const parsedCorsFromEnv = rawCors.split(",").map(s => s.trim()).filter(Boolean);

/* -------------------- Helpers -------------------- */
const sanitizeMongoUri = (uri) => {
  let u = uri.replace(/\s+/g, " ").trim();
  if (!/^mongodb(\+srv)?:\/\/.+/.test(u)) throw new Error("Invalid MONGO_URI format.");
  return u;
};

let MONGO_URI;
try {
  MONGO_URI = sanitizeMongoUri(RAW_URI);
} catch (err) {
  console.error("❌ Invalid Mongo URI:", err.message);
  process.exit(1);
}

/* -------------------- Security & Middleware -------------------- */
app.set("trust proxy", 1);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

/* -------------------- CORS -------------------- */
console.log("CORS origins from env:", parsedCorsFromEnv);

const allowedHostnames = new Set(parsedCorsFromEnv.map(o => {
  try {
    return new URL(o).hostname;
  } catch {
    return o.replace(/^https?:\/\//, "").replace(/\/$/, "");
  }
}));

console.log("Allowed hostnames (normalized):", Array.from(allowedHostnames));

const isVercelPreviewHost = (hostname) => {
  if (!hostname) return false;
  const lower = hostname.toLowerCase();
  return lower.endsWith(".vercel.app") && lower.includes("eliteworld");
};

const corsOptions = {
  origin: (origin, cb) => {
    if (!origin) {
      console.log("[CORS] No origin header detected (server/cli) -> allow");
      return cb(null, true);
    }

    let hostname;
    try {
      hostname = new URL(origin).hostname;
    } catch (e) {
      console.warn("[CORS] Malformed origin received:", origin);
      return cb(null, false);
    }

    if (allowedHostnames.has(hostname)) {
      console.log("[CORS] Allowed origin (env):", origin);
      return cb(null, true);
    }

    if (isVercelPreviewHost(hostname) || hostname === "localhost" || hostname === "127.0.0.1") {
      console.log("[CORS] Allowed origin (vercel-preview/localhost):", origin);
      return cb(null, true);
    }

    console.warn("[CORS] Blocked origin:", origin);
    return cb(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept", "x-bot-secret"],
  optionsSuccessStatus: 204,
};

app.use((req, res, next) => {
  if (req.method === "OPTIONS") {
    console.log(`[CORS DEBUG] Preflight ${req.method} ${req.originalUrl} from origin=${req.headers.origin || "none"}`);
  }
  next();
});

app.use(cors(corsOptions));

/* -------------------- Body + Cookies -------------------- */
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

/* -------------------- Rate Limiting -------------------- */
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 800,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

const authLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
});

console.log("NODE_ENV:", process.env.NODE_ENV);
console.log("JWT_SECRET set:", !!process.env.JWT_SECRET);
console.log("REFRESH_SECRET set:", !!process.env.REFRESH_SECRET);
console.log("CORS_ORIGINS (raw env):", rawCors);

app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);

/* -------------------- Health -------------------- */
app.get("/api/health", (req, res) => {
  console.log(`Health check from: ${req.ip || req.headers['x-forwarded-for'] || 'unknown'}`);
  return res.json({
    ok: true,
    env: process.env.NODE_ENV || "development",
    time: new Date().toISOString(),
    service: "eliteworld",
  });
});
app.get("/health", (req, res) => res.json({ ok: true, ts: Date.now() }));

/* ---------------------- Routes ---------------------- */
const safeMount = (path, mod) => {
  try {
    app.use(path, require(mod));
    console.log(`Mounted ${path}`);
  } catch (e) {
    console.warn(`Failed to mount ${mod}:`, e.stack || e.message || e);
  }
};

safeMount("/api/auth", "./routes/auth");
safeMount("/api/deposit", "./routes/deposit");
safeMount("/api/withdraw", "./routes/withdraw");
safeMount("/api/trade", "./routes/trade");
safeMount("/api/market", "./routes/market");
safeMount("/api/roi", "./routes/roi");
safeMount("/api/income", "./routes/income");
safeMount("/api/telegram", "./routes/telegramAuth");
safeMount("/api/referrals", "./routes/referrals");
safeMount("/api/referrals", "./routes/referralAggregate");

try {
  app.use("/api/admin", require("./routes/admin"));
} catch {
  app.get("/api/admin/ping", (req, res) => res.json({ ok: true }));
}



// -------------------- Auth helpers reused for Telegram consume-token --------------------
const isProd = process.env.NODE_ENV === "production";

function signAccess(user) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET missing in env");
  }
  return jwt.sign(
    { userId: user.userId, id: user._id },
    process.env.JWT_SECRET,
    { expiresIn: "15m" }
  );
}

function signRefresh(user) {
  if (!process.env.REFRESH_SECRET) {
    throw new Error("REFRESH_SECRET missing in env");
  }
  return jwt.sign(
    { userId: user.userId },
    process.env.REFRESH_SECRET,
    { expiresIn: "7d" }
  );
}

function setRefreshCookie(res, token) {
  const cookieOpts = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
  res.cookie("refresh_token", token, cookieOpts);
  console.log("setRefreshCookie(/auth/consume-token): refresh_token cookie set, secure=%s", isProd);
}

/* -------------------- Telegram integration endpoints -------------------- */

/**
 * INTERNAL: bot calls this to sync/create a user and get one-time token.
 * Protected by header x-bot-secret or Authorization: Bearer <secret>
 *
 * Behavior:
 * - Validates header secret against BOT_INTERNAL_SECRET
 * - Upserts a User by tgId (uses User.tgId)
 * - Upserts a TgLink by chatId linking user._id
 * - Returns signed oneTimeToken (short expiry) and userId/linked flag
 */
// INTERNAL: /internal/tg-sync
// INTERNAL: /internal/tg-sync
app.post('/internal/tg-sync', async (req, res) => {
  try {
    const headerSecretRaw = req.headers['x-bot-secret'] || (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    const headerSecret = headerSecretRaw ? String(headerSecretRaw).trim() : '';
    const expectedSecret = process.env.BOT_INTERNAL_SECRET ? String(process.env.BOT_INTERNAL_SECRET).trim() : '';
    if (!headerSecret || headerSecret !== expectedSecret) {
      return res.status(403).json({ error: 'forbidden' });
    }

    const { tgUser, referralCode, refCode, ref } = req.body;
    if (!tgUser || (typeof tgUser.id === 'undefined' || tgUser.id === null)) {
      return res.status(400).json({ error: 'missing tgUser' });
    }

    const tgId = String(tgUser.id);
    const chatId = String(tgUser.chatId || tgUser.id);
    const username = tgUser.username || null;
    const first = tgUser.first_name || tgUser.firstName || '';
    const last = tgUser.last_name || tgUser.lastName || '';
    const displayName = `${first} ${last}`.trim() || username || `tg-${tgId}`;

    // 👇 yaha se referralCode normalize
    const usedReferralCodeRaw = referralCode || refCode || ref || null;
    const usedReferralCode = usedReferralCodeRaw
      ? String(usedReferralCodeRaw).trim().toUpperCase()
      : null;

    let sponsorId = null;
    let referralTreePath = [];

    // 👇 Agar referral code aaya hai to sponsor dhundo
    if (usedReferralCode) {
      const sponsor = await User.findOne({ referralId: usedReferralCode });
      if (sponsor) {
        sponsorId = sponsor.userId; // ya sponsor._id bhi rakh sakte the, tumne userId choose kiya hai
        referralTreePath = [
          ...(sponsor.referralTreePath || []),
          sponsor.userId,
        ];
        console.log(
          '[tg-sync] sponsor mil gaya',
          usedReferralCode,
          '->',
          sponsorId
        );
      } else {
        console.log(
          '[tg-sync] referral code mila, par sponsor nahi mila:',
          usedReferralCode
        );
      }
    }

    const now = new Date();

    // 🔁 Pehle check karo user exist karta hai ya nahi
    let user = await User.findOne({ tgId });

    let isNew = false;
    if (!user) {
      // 🆕 Naya user (yahi pe sponsorId + referralTreePath set karte hain)
      isNew = true;
      user = await User.create({
        tgId,
        name: displayName,
        password: 'bot-created',

        userId: `USER${Date.now().toString().slice(-10)}${Math.floor(
          Math.random() * 90 + 10
        )}`,

        // ✅ Referral fields
        sponsorId, // null hoga agar referral code nahi tha / galat tha
        referralTreePath,

        // apna referral code (unique)
        referralId: `REF-${Math.random()
          .toString(36)
          .substr(2, 6)
          .toUpperCase()}`,

        // basic account defaults
        tradePower: 100,
        dailyROI: 6,
        roiLots: [
          {
            amount: 100,
            snapshotROI: 6,
          },
        ],

        lastSeenAt: now,
        createdAt: now,
      });
      console.log('[tg-sync] New user created for tgId=', tgId, 'userId=', user.userId);
    } else {
      // 👴 Purana user: sirf lastSeen update karo
      user.lastSeenAt = now;
      await user.save();
      console.log('[tg-sync] Existing user updated for tgId=', tgId, 'userId=', user.userId);
    }

    // TgLink mapping same rakho jaise pehle tha
    try {
      await TgLink.deleteMany({
        $or: [{ userId: String(user.userId || user._id) }, { chatId }],
      });
      const link = await TgLink.create({
        userId: String(user.userId || user._id),
        chatId,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const oneTimeToken = jwt.sign(
        { sub: user.userId, t: 'one_time' },
        process.env.JWT_SECRET,
        { expiresIn: '5m' }
      );

      return res.json({
        oneTimeToken,
        userId: user.userId,
        linked: true,
        isNew,
      });
    } catch (linkErr) {
      if (linkErr && linkErr.code === 11000) {
        console.warn('TgLink create race detected, fetching existing link...');
        const existing = await TgLink.findOne({
          $or: [{ chatId }, { userId: String(user.userId || user._id) }],
        });
        const oneTimeToken = jwt.sign(
          { sub: user.userId, t: 'one_time' },
          process.env.JWT_SECRET,
          { expiresIn: '5m' }
        );
        return res.json({
          oneTimeToken,
          userId: user.userId,
          linked: !!existing,
          isNew,
        });
      }
      console.error(
        'internal/tg-sync link error:',
        linkErr && (linkErr.stack || linkErr.message || linkErr)
      );
      return res.status(500).json({ error: 'server_error' });
    }
  } catch (err) {
    console.error(
      'internal/tg-sync error',
      err && (err.stack || err.message || err)
    );
    return res.status(500).json({ error: 'server_error' });
  }
});




/**
 * Consume one-time token (issued by /internal/tg-sync) and return session token for frontend.
 * The frontend (web app) will POST the oneTimeToken here to create a session (or link).
 */
// Consume one-time token and set HttpOnly session cookie
// Consume one-time token and set HttpOnly session cookie
/**
 * Consume one-time token (issued by /internal/tg-sync) and return session token for frontend.
 * - Verifies oneTimeToken (JWT_SECRET)
 * - Finds user
 * - Creates refresh token (REFRESH_SECRET) + cookie "refresh_token"
 * - Creates access token (JWT_SECRET) and returns as "token" in JSON
 */
// Consume one-time token and set HttpOnly session cookie + return access token
// Consume one-time token and set proper refresh + return access token
app.post("/auth/consume-token", async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: "missing token" });

    if (!process.env.JWT_SECRET || !process.env.REFRESH_SECRET) {
      console.error("/auth/consume-token: JWT_SECRET or REFRESH_SECRET missing in env");
      return res.status(500).json({ error: "server_misconfig" });
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch (e) {
      console.warn("/auth/consume-token: invalid/expired token", e && e.message);
      return res.status(401).json({ error: "invalid_or_expired" });
    }

    if (payload.t !== "one_time") {
      return res.status(400).json({ error: "invalid_token_type" });
    }

    const user = await User.findOne({ userId: payload.sub });
    if (!user) return res.status(404).json({ error: "user_not_found" });

    // ✅ 1) Proper REFRESH token (same as /api/auth/refresh expects)
    const refreshToken = jwt.sign(
      { userId: user.userId },
      process.env.REFRESH_SECRET,
      { expiresIn: "7d" }
    );

    const isProd = process.env.NODE_ENV === "production";
    res.cookie("refresh_token", refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? "none" : "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    // ✅ 2) Access token (same payload as /login)
    const accessToken = jwt.sign(
      { userId: user.userId, id: user._id },
      process.env.JWT_SECRET,
      { expiresIn: "15m" }
    );

    // ✅ 3) Return token so frontend localStorage me rakh sake
    return res.json({
      // success flag optional, but rakh lete hain:
      success: true,
      token: accessToken,
      user: { id: user.userId, name: user.name, tgId: user.tgId || null },
    });
  } catch (err) {
    console.error("/auth/consume-token error", err && (err.stack || err.message || err));
    return res.status(500).json({ error: "server_error" });
  }
});







/**
 * Fallback verify code endpoint (used by bot's /auth fallback)
 * This logic marks code used and creates TgLink (atomic as before).
 */
app.post('/api/telegram/verify-code', async (req, res) => {
  try {
    const { code, chatId } = req.body;
    if (!code) return res.json({ success: false, message: 'missing code' });

    const now = new Date();
    const auth = await TgAuthCode.findOneAndUpdate(
      { code: code, used: false, expiresAt: { $gt: now } },
      { $set: { used: true, usedAt: now } },
      { returnDocument: 'after' }
    );

    if (!auth) return res.json({ success: false, message: 'invalid or expired code' });

    // remove older links for this user or chat, then create new
    await TgLink.deleteMany({ $or: [{ userId: auth.userId }, { chatId }] });
    await TgLink.create({ userId: auth.userId, chatId, createdAt: new Date() });

    console.log('/api/telegram/verify-code: linked', auth.userId, '->', chatId);
    return res.json({ success: true });
  } catch (err) {
    console.error('/api/telegram/verify-code error', err && (err.stack || err.message || err));
    return res.status(500).json({ success: false, message: 'server error' });
  }
});

/* -------------------- Errors -------------------- */
app.use((err, req, res, next) => {
  console.error("Middleware Error:", err?.message || err);
  if (String(err).toLowerCase().includes("cors")) {
    return res.status(403).json({ message: "CORS blocked" });
  }
  return res.status(500).json({ message: "Server error" });
});

/* -------------------- 404 -------------------- */
app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

/* -------------------- Start -------------------- */
(async () => {
  try {
    console.log("Connecting Mongo:", MONGO_URI ? MONGO_URI.replace(/(mongodb.*:).*@/, "$1****@") : "(not set)");
    await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    console.log("MongoDB Connected");
    app.listen(APP_PORT, () => console.log(`🚀 Server running on port ${APP_PORT}`));
  } catch (err) {
    console.error("Mongo Error:", err?.message || err);
    process.exit(1);
  }
})();
