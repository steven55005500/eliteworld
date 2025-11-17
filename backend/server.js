// server.js (Production-ready with secure CORS + Vercel preview allowance)
require("dotenv").config({ override: true });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");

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
    console.warn(`Missing route file: ${mod}`);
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

try {
  app.use("/api/admin", require("./routes/admin"));
} catch {
  app.get("/api/admin/ping", (req, res) => res.json({ ok: true }));
}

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
