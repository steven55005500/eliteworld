// server.js (Production-ready with secure CORS + Vercel preview allowance)
require("dotenv").config({ override: true });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken"); // <-- added

// Models used by telegram endpoints
const TgLink = require("./models/TgLink");
const TgAuthCode = require("./models/TgAuthCode");
const User = require("./models/User");

const app = express();

/* -------------------- Config -------------------- */
const APP_PORT = Number((process.env.PORT || "5000").trim());
const RAW_URI = (process.env.MONGO_URI || "mongodb://localhost:27017/eliteworld").trim();

// Read CORS origins from env (CORS_ORIGINS comma-separated) or fallback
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
// Use origins from CORS_ORIGINS env; allow non-browser requests when origin absent
console.log("CORS origins from env:", parsedCorsFromEnv);

/**
 * Build a normalized set of allowed hostnames from the env entries.
 * Accept Vercel preview hosts that start with "eliteworld" and end with ".vercel.app"
 * Allow localhost / 127.0.0.1
 */

const allowedHostnames = new Set(parsedCorsFromEnv.map(o => {
  // normalize entries: if user provided a full origin (https://...), extract hostname;
  // otherwise fallback to raw string with protocol stripped.
  try {
    return new URL(o).hostname;
  } catch {
    return o.replace(/^https?:\/\//, "").replace(/\/$/, "");
  }
}));

console.log("Allowed hostnames (normalized):", Array.from(allowedHostnames));

const isVercelPreviewHost = (hostname) => {
  // conservative: require 'eliteworld' prefix somewhere in the host and .vercel.app suffix
  if (!hostname) return false;
  const lower = hostname.toLowerCase();
  return lower.endsWith(".vercel.app") && lower.includes("eliteworld");
};

const corsOptions = {
  origin: (origin, cb) => {
    // server-to-server / CLI (no Origin header) -> allow
    if (!origin) {
      console.log("[CORS] No origin header detected (server/cli) -> allow");
      return cb(null, true);
    }

    // parse origin to get hostname
    let hostname;
    try {
      hostname = new URL(origin).hostname;
    } catch (e) {
      console.warn("[CORS] Malformed origin received:", origin);
      // Deny but don't pass an error object so the cors middleware responds cleanly
      return cb(null, false);
    }

    // exact hostname match from env
    if (allowedHostnames.has(hostname)) {
      console.log("[CORS] Allowed origin (env):", origin);
      return cb(null, true);
    }

    // allow vercel preview pattern or localhost
    if (isVercelPreviewHost(hostname) || hostname === "localhost" || hostname === "127.0.0.1") {
      console.log("[CORS] Allowed origin (vercel-preview/localhost):", origin);
      return cb(null, true);
    }

    console.warn("[CORS] Blocked origin:", origin);
    // Deny the origin (cb(null, false)) rather than passing an Error, so the middleware
    // can respond to preflight cleanly and the browser gets the expected behavior.
    return cb(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept"],
  optionsSuccessStatus: 204,
};

// debug middleware for preflight appearance in logs
app.use((req, res, next) => {
  if (req.method === "OPTIONS") {
    console.log(`[CORS DEBUG] Preflight ${req.method} ${req.originalUrl} from origin=${req.headers.origin || "none"}`);
  }
  next();
});

// apply CORS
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

/* -------------------- Telegram integration endpoints -------------------- */
/**
 * NOTE:
 * - These routes are intentionally placed inside server.js for quick integration.
 * - They depend on TgLink, TgAuthCode, User models (imported above).
 * - Ensure process.env.BOT_INTERNAL_SECRET and process.env.JWT_SECRET are set.
 */

/**
 * INTERNAL: bot calls this to sync/create a user and get one-time token.
 * Protected by header x-bot-secret (set to BOT_INTERNAL_SECRET in .env)
 */
app.post('/internal/tg-sync', async (req, res) => {
  try {
    // DEBUG: log headers (temporary)
    console.log('/internal/tg-sync invoked. headers:', {
      'x-bot-secret': req.headers['x-bot-secret'],
      authorization: req.headers['authorization'],
    });

    // log what backend currently reads from env (stringified to reveal invisibles)
    console.log('backend env BOT_INTERNAL_SECRET (raw):', JSON.stringify(process.env.BOT_INTERNAL_SECRET));

    // parse header (Authorization: Bearer <secret>) or x-bot-secret
    const authHeader = req.headers['authorization'] || '';
    const bearerMatch = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    const headerSecretRaw = req.headers['x-bot-secret'] || (bearerMatch ? bearerMatch[1] : null);

    const headerSecret = headerSecretRaw ? String(headerSecretRaw).trim() : '';
    const expectedSecret = process.env.BOT_INTERNAL_SECRET ? String(process.env.BOT_INTERNAL_SECRET).trim() : '';

    console.log('headerSecret (trimmed):', JSON.stringify(headerSecret));
    console.log('expectedSecret (trimmed):', JSON.stringify(expectedSecret));

    if (!headerSecret || headerSecret !== expectedSecret) {
      console.warn('/internal/tg-sync: forbidden (bad or missing secret) - mismatch');
      return res.status(403).json({ error: 'forbidden' });
    }

    const { tgUser } = req.body;
    if (!tgUser) return res.status(400).json({ error: 'missing tgUser' });

    // existing user creation/token logic continues unchanged...
    let user = await User.findOne({ telegramId: tgUser.id });
    if (!user) {
      const publicId = 'USER' + Date.now();
      user = await User.create({
        telegramId: tgUser.id,
        name: `${tgUser.first_name || ''} ${tgUser.last_name || ''}`.trim(),
        userId: publicId,
        password: 'bot-created',
        referralId: `REF-${publicId}`
      });
      console.log('/internal/tg-sync: created user', user.userId);
    } else {
      console.log('/internal/tg-sync: found user', user.userId || user._id);
    }

    const oneTimeToken = jwt.sign({ sub: user.userId, t: 'one_time' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    return res.json({ oneTimeToken, isNew: ((Date.now() - new Date(user.createdAt).getTime()) < 5000), userId: user.userId });
  } catch (err) {
    console.error('internal/tg-sync error', err);
    return res.status(500).json({ error: 'server_error' });
  }
});




/**
 * Consume one-time token and return session token for frontend
 */
app.post('/auth/consume-token', async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'missing token' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.t !== 'one_time') throw new Error('invalid token type');

    const user = await User.findOne({ userId: payload.sub });
    if (!user) return res.status(404).json({ error: 'user not found' });

    // issue session token (adjust claims as needed)
    const sessionToken = jwt.sign({ sub: user.userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token: sessionToken, user: { id: user.userId, name: user.name, telegramId: user.telegramId } });
  } catch (err) {
    console.error('/auth/consume-token error', err?.message || err);
    return res.status(401).json({ error: 'invalid or expired token' });
  }
});

/**
 * Fallback: verify code endpoint (bot may call this)
 * Marks the code used atomically and creates TgLink.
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

    // create/update link atomically: remove old ones and create new
    await TgLink.deleteMany({ $or: [{ userId: auth.userId }, { chatId }] });
    await TgLink.create({ userId: auth.userId, chatId, createdAt: new Date() });

    console.log('/api/telegram/verify-code: linked', auth.userId, '->', chatId);
    return res.json({ success: true });
  } catch (err) {
    console.error('/api/telegram/verify-code error', err);
    return res.status(500).json({ success: false, message: 'server error' });
  }
});

/* -------------------- Errors -------------------- */
app.use((err, req, res, next) => {
  console.error("Middleware Error:", err?.message || err);
  if (String(err).toLowerCase().includes("cors")) {
    // If a middleware passed a CORS-related Error object, send 403 with friendly message.
    // Note: with the cb(null, false) approach above we should not hit this for origin denials.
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
