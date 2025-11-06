// routes/income.js
const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const IncomeHistory = require("../models/IncomeHistory");

router.get("/history", auth, async (req, res) => {
  const userId = req.user.userId;
  const rows = await IncomeHistory.find({ userId }).sort({ createdAt: -1 });
  res.json({ success: true, history: rows });
});

module.exports = router;
