// server.js (Production + Vercel CORS)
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
const FRONTEND = (process.env.CORS_ORIGIN || "https://eliteworld.vercel.app")
  .split(",")[0]
  .trim();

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

/* -------------------- CORS (ONLY VERCEL SUPPORT) -------------------- */
const allowedOrigins = [
  FRONTEND,

  // Vercel Preview Deployments:
  /^https:\/\/eliteworld-[a-z0-9]+--himesh-lohanas-projects\.vercel\.app$/,
  /^https:\/\/eliteworld-[a-z0-9]+\.himesh-lohanas-projects\.vercel\.app$/,
  /^https:\/\/.*-himesh-lohanas-projects\.vercel\.app$/,

  // Production domain
  "https://eliteworld.vercel.app",
];

const corsOptions = {
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // Postman/server allowed

    const ok = allowedOrigins.some((rule) =>
      rule instanceof RegExp ? rule.test(origin) : rule === origin
    );

    if (ok) return cb(null, true);

    console.warn("❌ CORS BLOCKED:", origin);
    return cb(new Error("CORS blocked"));
  },
  credentials: true,
};

app.use(cors(corsOptions));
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
console.log("CORS_ORIGINS:", process.env.CORS_ORIGINS);

app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);

/* -------------------- Health (guaranteed) -------------------- */
// Add a guaranteed API health endpoint (useful for load balancers, uptime checks, and your frontend)
app.get("/api/health", (req, res) => {
  // simple log so you can see health checks in Railway HTTP logs
  console.log(`Health check from: ${req.ip || req.headers['x-forwarded-for'] || 'unknown'}`);
  return res.json({
    ok: true,
    env: process.env.NODE_ENV || "development",
    time: new Date().toISOString(),
    service: "eliteworld",
  });
});

// keep legacy /health route too (backwards compatibility)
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
    console.log("Connecting Mongo:", MONGO_URI.replace(/(mongodb.*:).*@/, "$1****@"));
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
