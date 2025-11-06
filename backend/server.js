// server.js
require("dotenv").config();

const express   = require("express");
const mongoose  = require("mongoose");
const cors      = require("cors");
const helmet    = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();

/* -------------------- Config -------------------- */
const APP_PORT  = Number(process.env.PORT || 5000);
const MONGO_URI = process.env.MONGO_URI || "mongodb://localhost:27017/eliteworld";

// CORS allowlist (comma-separated)
const RAW_ORIG   = process.env.CORS_ORIGIN || "http://localhost:3000";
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

// Optional: BSC listener
let attachPaymentListener = null;
try {
  attachPaymentListener = require("./ws/listener").attachPaymentListener;
} catch {
  // optional
}

/* -------------------- App Setup -------------------- */
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

// CORS + preflight
app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true); // Postman / server-to-server
      return cb(null, ORIGINSSET.has(origin));
    },
    credentials: true,
  })
);

// ⚠️ Express 5: use a RegExp (NOT string) for preflight wildcard
app.options(/.*/, cors());

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Basic global rate limit
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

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
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 10_000,
      maxPoolSize: 20,
      retryWrites: true,
    });
    console.log("✅ MongoDB Connected");

    server = app.listen(APP_PORT, () => {
      console.log(`🚀 Server running on port ${APP_PORT}`);
      console.log(`🔗 Allowed CORS origins: ${[...ORIGINSSET].join(", ")}`);
    });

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
