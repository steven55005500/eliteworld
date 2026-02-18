// server.js
require("dotenv").config({ override: true });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");

const app = express();

/* -------------------- CONFIG -------------------- */
const PORT = Number(process.env.PORT || 5000);
const MONGO_URI =
  process.env.MONGO_URI || "mongodb://localhost:27017/eliteworld";

/* -------------------- SECURITY -------------------- */
app.set("trust proxy", 1);
app.use(helmet());
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* -------------------- CORS -------------------- */
app.use(
  cors({
    origin: [
      "https://eliteinfinity.live",
      "http://localhost:3000",
    ],
    credentials: true,
  })
);

/* -------------------- RATE LIMIT -------------------- */
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 500,
  })
);

/* -------------------- HEALTH -------------------- */
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    env: process.env.NODE_ENV || "development",
    time: new Date().toISOString(),
  });
});

/* -------------------- ROUTES -------------------- */

// IMPORTANT: Telegram auth mounted here
app.use("/api/auth", require("./routes/telegramAuth"));

app.use("/api/deposit", require("./routes/deposit"));
app.use("/api/withdraw", require("./routes/withdraw"));
app.use("/api/trade", require("./routes/trade"));
app.use("/api/market", require("./routes/market"));
app.use("/api/roi", require("./routes/roi"));
app.use("/api/income", require("./routes/income"));
app.use("/api/referrals", require("./routes/referralAggregate"));

try {
  app.use("/api/admin", require("./routes/admin"));
} catch {
  app.get("/api/admin/ping", (req, res) => res.json({ ok: true }));
}

/* -------------------- ERROR HANDLER -------------------- */
app.use((err, req, res, next) => {
  console.error("Server Error:", err);
  res.status(500).json({ message: "Server error" });
});

/* -------------------- 404 -------------------- */
app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

/* -------------------- START -------------------- */
mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log("✅ MongoDB Connected");
    app.listen(PORT, () =>
      console.log(`🚀 Server running on port ${PORT}`)
    );
  })
  .catch((err) => {
    console.error("MongoDB Error:", err.message);
    process.exit(1);
  });
