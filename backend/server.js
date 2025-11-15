// server.js (Production + Vercel CORS) - updated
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

// FRONTEND from env or fallback
// support both CORS_ORIGINS (plural) and older CORS_ORIGIN (singular)
const rawCors = (process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || "https://eliteworld.vercel.app").trim();
const parsedCorsFromEnv = rawCors
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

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

/* -------------------- CORS (Vercel + Preview support) -------------------- */

// Build allowed origins array: env entries + explicit preview + regex patterns
/* --------- REPLACE your CORS block with this updated version --------- */

// Build allowed origins array (same as you had)
const allowedOrigins = [
  ...parsedCorsFromEnv,
  "https://eliteworld-git-main-himesh-lohanas-projects.vercel.app",
  /^https:\/\/eliteworld-[a-z0-9]+--himesh-lohanas-projects\.vercel\.app$/,
  /^https:\/\/eliteworld-[a-z0-9]+\.himesh-lohanas-projects\.vercel\.app$/,
  /^https:\/\/.*-himesh-lohanas-projects\.vercel\.app$/,
  "https://eliteworld.vercel.app",
];

const stringOrigins = Array.from(new Set(allowedOrigins.filter(o => typeof o === "string")));
const regexOrigins = allowedOrigins.filter(o => o instanceof RegExp);

console.log("CORS list (string origins):", stringOrigins);
console.log("CORS list (regex patterns):", regexOrigins);

// origin checker function — returns cb(null, true) for allowed, cb(null, false) for blocked
const originAllowed = (origin) => {
  if (!origin) return true; // server-to-server / curl
  if (stringOrigins.includes(origin)) return true;
  for (const re of regexOrigins) {
    try {
      if (re.test(origin)) return true;
    } catch (e) { /* ignore bad regex */ }
  }
  return false;
};

const corsOptions = {
  origin: (origin, cb) => {
    if (originAllowed(origin)) {
      // IMPORTANT: set Vary header so CDNs/proxies handle responses per-origin
      return cb(null, true);
    }
    // don't throw an Error here — return false so cors middleware simply won't set CORS headers.
    // We'll return a clean 403 for browser requests in a small middleware below.
    return cb(null, false);
  },
  credentials: true,
  methods: ["GET","POST","PUT","PATCH","DELETE","OPTIONS"],
  allowedHeaders: ["Content-Type","Authorization","X-Requested-With","Accept"],
  optionsSuccessStatus: 204,
};

app.use((req, res, next) => {
  // Ensure Vary: Origin for proper caching behavior
  res.header("Vary", "Origin");
  next();
});

app.use(cors(corsOptions));

// Handle preflight for all routes explicitly (will use corsOptions)
app.options("/*", cors(corsOptions), (req, res) => res.sendStatus(204));

// If a browser origin was blocked, respond with 403 and tidy message (but with no CORS headers)
// This middleware runs AFTER cors() above — it detects when origin header exists but cors didn't allow it.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !originAllowed(origin)) {
    console.warn("❌ CORS BLOCKED (middleware):", origin);
    return res.status(403).json({ message: "CORS blocked" });
  }
  return next();
});


app.use(cors(corsOptions));
// ensure preflight handled for all routes
app.options(/.*/, cors(corsOptions));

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

/* -------------------- Health (guaranteed) -------------------- */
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

try {
  app.use("/api/admin", require("./routes/admin"));
} catch {
  app.get("/api/admin/ping", (req, res) => res.json({ ok: true }));
}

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
    app.listen(APP_PORT, () =>
      console.log(`🚀 Server running on port ${APP_PORT}`)
    );
  } catch (err) {
    console.error("Mongo Error:", err?.message || err);
    process.exit(1);
  }
})();
