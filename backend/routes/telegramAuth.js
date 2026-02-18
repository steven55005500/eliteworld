const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const User = require("../models/User"); // adjust path if needed
const jwt = require("jsonwebtoken");

router.post("/telegram", async (req, res) => {
  try {
    const data = req.body;

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const secret = crypto.createHash("sha256").update(botToken).digest();

    const checkString = Object.keys(data)
      .filter((key) => key !== "hash")
      .sort()
      .map((key) => `${key}=${data[key]}`)
      .join("\n");

    const hmac = crypto
      .createHmac("sha256", secret)
      .update(checkString)
      .digest("hex");

    if (hmac !== data.hash) {
      return res.status(401).json({
        success: false,
        message: "Invalid Telegram authentication",
      });
    }

    // find or create user
    let user = await User.findOne({ telegramId: data.id });

    if (!user) {
      user = await User.create({
        telegramId: data.id,
        username: data.username,
        firstName: data.first_name,
      });
    }

    const token = jwt.sign(
      { id: user._id },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      success: true,
      token,
      user,
    });

  } catch (error) {
    console.error("Telegram login error:", error);
    res.status(500).json({ success: false });
  }
});

module.exports = router;
