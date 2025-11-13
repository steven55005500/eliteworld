// server.js (production-ready with Netlify preview CORS)
require("dotenv").config({ override: true });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");

const app = express();

/* -------------------- Config -------------------- */
const APP_PORT = Number((process.env.PORT || "5000").toString().trim());
const RAW_URI = (process.env.MONGO_URI || "mongodb://localhost:27017/eliteworld").trim();

// Prefer env frontend if provided otherwise fallback to the known domain
const FRONTEND = (process.env.CORS_ORIGIN || "https://stupendous-genie-0da7fb.netlify.app").split(",")[0].trim();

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

/* -------------------- CORS (MAIN + PREVIEW SUPPORT) -------------------- */
// allow explicit FRONTEND plus any netlify preview that matches pattern
const allowedOrigins = [
  FRONTEND,
  // allow preview deploys like https://<random>--stupendous-genie-0da7fb.netlify.app
  new RegExp(`^https:\\/\\/.*--${FRONTEND.replace(/^https?:\\/\\//, "").replace(/\./g, "\\.")}$`)
];

const corsOptions = {
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // allow curl/postman/server-to-server
    const ok = allowedOrigins.some(rule => (rule instanceof RegExp ? rule.test(origin) : rule === origin));
    if (ok) return cb(null, true);
    console.warn("❌ CORS blocked:", origin);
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
const globalLimiter = rateLimit({
  windowMs: 60_000,
  max: 800,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(globalLimiter);

const authLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
});
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);

/* ---------------------- Routes ---------------------- */
const safeMount = (path, mod) => {
  try {
    app.use(path, require(mod));
    console.log(`Mounted ${path}`);
  } catch (e) {
    console.warn(`Route missing: ${mod}`, e?.message || "");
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

/* -------------------- Health -------------------- */
app.get("/health", (req, res) => res.json({ ok: true, ts: Date.now() }));

/* -------------------- Errors -------------------- */
app.use((err, req, res, next) => {
  console.error("Middleware error:", err?.message || err);
  // If this was a CORS error, respond 403 so browser sees it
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
let server;
(async () => {
  try {
    console.log("Connecting to Mongo:", MONGO_URI.replace(/(mongodb.*:).*@/, "$1****@"));
    await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    console.log("MongoDB Connected");

    server = app.listen(APP_PORT, () => console.log(`Server on port ${APP_PORT}`));
  } catch (err) {
    console.error("Mongo Error:", err?.message || err);
    process.exit(1);
  }
})();
