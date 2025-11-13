require("dotenv").config({ override: true });

const express   = require("express");
const mongoose  = require("mongoose");
const cors      = require("cors");
const helmet    = require("helmet");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");

const app = express();

/* -------------------- Config -------------------- */
const APP_PORT  = Number((process.env.PORT || "5000").toString().trim());
const RAW_URI   = (process.env.MONGO_URI || "mongodb://localhost:27017/eliteworld").trim();
const RAW_ORIG  = (process.env.CORS_ORIGIN || "http://localhost:3000").trim();

const ORIGINSSET = new Set(
  RAW_ORIG.split(",").map((s) => s.trim()).filter(Boolean)
);

// Warn on missing env
["JWT_SECRET", "MONGO_URI"].forEach((k) => {
  if (!process.env[k]) console.warn(`⚠️  ENV warning: ${k} not set`);
});
["DEPOSIT_ADDRESS", "BSC_WSS", "USDT_CONTRACT"].forEach((k) => {
  if (!process.env[k]) console.log(`ℹ️  Optional ENV: ${k} not set (listener may be skipped)`);
});

/* -------------------- Helpers -------------------- */
const maskMongoUri = (uri) => uri.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@");

const sanitizeMongoUri = (uri) => {
  let u = uri
    .replace(/\u00A0/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (u.startsWith("mongodb+srv://")) {
    if (/:\d+/.test(u)) throw new Error("MONGO_URI (SRV) must not include a port (e.g., :27017).");
    if (!/\.mongodb\.net/.test(u)) throw new Error("MONGO_URI host must end with .mongodb.net for SRV URIs.");
  }
  if (!/^mongodb(\+srv)?:\/\/.+/.test(u)) {
    throw new Error("MONGO_URI must start with mongodb:// or mongodb+srv://");
  }
  if (/_mongodb\._tcp|>\s*$|<\s*$/.test(u)) {
    throw new Error("MONGO_URI contains invalid artifacts. Copy a fresh URI from Atlas.");
  }
  return u;
};

let MONGO_URI;
try {
  MONGO_URI = sanitizeMongoUri(RAW_URI);
} catch (e) {
  console.error("❌ MONGO_URI invalid:", e.message);
  console.error("Received:", maskMongoUri(RAW_URI));
  process.exit(1);
}

/* -------------------- App Setup -------------------- */
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

// CORS + cookies (same options for normal + preflight)
const corsOptions = {
  origin(origin, cb) {
    if (!origin) return cb(null, true);      // Postman / server-to-server
    return cb(null, ORIGINSSET.has(origin)); // only allow listed origins
  },
  credentials: true,                         // send cookies
};
app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

// Cookies BEFORE routes
app.use(cookieParser());

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// ===== Rate limiting (dev-friendly) =====

// Global limiter: allow plenty; skip preflight/health/market polling
const apiLimiter = rateLimit({
  windowMs: 60_000,
  max: 800, // higher for dev; tune down in prod
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    req.method === "OPTIONS" ||
    req.path === "/health" ||
    req.path === "/version" ||
    req.path.startsWith("/api/market"),
});
app.use(apiLimiter);

// Tight limiter ONLY for brute-force sensitive routes
const authTightLimiter = rateLimit({
  windowMs: 60_000,
  max: 10, // 10 attempts/min
  standardHeaders: true,
  legacyHeaders: false,
});
// ✅ Apply ONLY to login/register (NOT /me or /refresh)
app.use("/api/auth/login", authTightLimiter);
app.use("/api/auth/register", authTightLimiter);

/* ---------------------- Routes ---------------------- */
const safeMount = (path, modPath) => {
  try {
    app.use(path, require(modPath));
    console.log(`✅ Mounted ${path} -> ${modPath}`);
  } catch (e) {
    console.warn(`⚠️  Skipped ${path} (${modPath} not found):`, e?.message || e);
  }
};

safeMount("/api/auth",     "./routes/auth");
safeMount("/api/deposit",  "./routes/deposit");
safeMount("/api/withdraw", "./routes/withdraw");
safeMount("/api/trade",    "./routes/trade");
safeMount("/api/market",   "./routes/market");
safeMount("/api/roi",      "./routes/roi");
safeMount("/api/income",   "./routes/income");

// Admin must be mounted
try {
  app.use("/api/admin", require("./routes/admin"));
  console.log("✅ Mounted /api/admin -> ./routes/admin");
} catch (e) {
  console.warn("⚠️  Admin routes missing; mounting a temporary /api/admin/ping");
  app.get("/api/admin/ping", (_req, res) =>
    res.json({ ok: true, note: "admin routes file missing; create routes/admin.js" })
  );
}

/* --------- Health & Version --------- */
app.get("/health", (_req, res) =>
  res.json({ ok: true, uptime: process.uptime(), ts: Date.now() })
);
app.get("/version", (_req, res) =>
  res.json({ name: "eliteworld-backend", version: "1.0.0" })
);

/* --------------- JSON Error Safety --------------- */
app.use((err, _req, res, _next) => {
  if (err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({ message: "Invalid JSON payload" });
  }
  console.error("Unhandled middleware error:", err);
  return res.status(500).json({ message: "Unexpected server error" });
});

/* ------------------------ 404 ------------------------ */
app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

/* ------------------ Mongo & Start ------------------ */
let server;
(async () => {
  try {
    console.log("🔐 Using MONGO_URI:", maskMongoUri(MONGO_URI));
    console.log("🌐 Allowed CORS origins:", [...ORIGINSSET].join(", ") || "(none)");
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 10_000,
      maxPoolSize: 20,
      retryWrites: true,
    });
    console.log("✅ MongoDB Connected");

    server = app.listen(APP_PORT, () => {
      console.log(`🚀 Server running on port ${APP_PORT}`);
    });

    // Optional: BSC listener
    let attachPaymentListener = null;
    try {
      attachPaymentListener = require("./ws/listener").attachPaymentListener;
    } catch {
      // optional
    }
    if (attachPaymentListener && process.env.BSC_WSS && process.env.USDT_CONTRACT) {
      try {
        attachPaymentListener();
        console.log("🔔 BSC payment listener attached");
      } catch (e) {
        console.warn("⚠️  Could not attach BSC listener:", e?.message || e);
      }
    } else {
      console.log("ℹ️  Skipping BSC listener (missing module or env).");
    }
  } catch (err) {
    console.error("❌ MongoDB Error:", err?.message || err);
    process.exit(1);
  }
})();

/* --------------- Graceful Shutdown --------------- */
const graceful = async (signal) => {
  try {
    console.log(`\n${signal} received: closing server...`);
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.connection.close();
    console.log("🧹 Cleanup complete. Bye!");
    process.exit(0);
  } catch (e) {
    console.error("Shutdown error:", e);
    process.exit(1);
  }
};

process.on("SIGINT",  () => graceful("SIGINT"));
process.on("SIGTERM", () => graceful("SIGTERM"));
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  process.exit(1);
});
process.on("unhandledRejection", (err) => {
  console.error("Unhandled rejection:", err);
});
