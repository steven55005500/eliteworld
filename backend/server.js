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
 * acceptVercelPreview(origin)
 * - Allows Vercel preview subdomains for your project (e.g. eliteworld-xxxxx.vercel.app)
 * - Allows explicit production vercel domain and localhost dev
 *
 * NOTE: This is intentionally conservative: it only allows vercel hostnames that
 * start with "eliteworld" and end with ".vercel.app". Remove or tighten this
 * if you want only fully-explicit origins from env variables.
 */
const acceptVercelPreview = (origin) => {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
    if (host === "eliteworld.vercel.app") return true;              // explicit production Vercel domain
    if (host.endsWith(".vercel.app") && host.startsWith("eliteworld")) return true; // preview pattern
    if (host === "localhost" || host === "127.0.0.1") return true; // local dev
  } catch (e) {
    return false;
  }
  return false;
};

const corsOptions = {
  origin: (origin, cb) => {
    // allow server-to-server / CLI (no origin header)
    if (!origin) {
      console.log("[CORS] No Origin (server/CLI) - allowed");
      return cb(null, true);
    }

    // exact match from env
    if (parsedCorsFromEnv.includes(origin)) {
      console.log("[CORS] Origin allowed (env):", origin);
      return cb(null, true);
    }

    // allow vercel preview pattern / localhost
    if (acceptVercelPreview(origin)) {
      console.log("[CORS] Origin allowed (preview/localhost):", origin);
      return cb(null, true);
    }

    console.warn("❌ CORS BLOCKED:", origin);
    return cb(new Error("CORS blocked"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept"],
  optionsSuccessStatus: 204,
};

app.use((req, res, next) => {
  // Helpful debug for seeing preflight exercise in logs
  if (req.method === "OPTIONS") {
    console.log(`[CORS DEBUG] Preflight ${req.method} ${req.originalUrl} from origin=${req.headers.origin || "none"}`);
  }
  next();
});

app.use(cors(corsOptions));
// NOTE: explicit app.options("*", ...) removed to avoid path-to-regexp error.
// cors middleware via app.use(cors(...)) will handle OPTIONS preflight automatically.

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

try {
  app.use("/api/admin", require("./routes/admin"));
} catch {
  app.get("/api/admin/ping", (req, res) => res.json({ ok: true }));
}

/* -------------------- Errors -------------------- */
app.use((err, req, res, next) => {
  console.error("Middleware Error:", err?.message || err);
  if (String(err).toLowerCase().includes("cors")) {
    // send understandable error to client while logging full error server-side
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
