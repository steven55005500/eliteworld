const jwt = require("jsonwebtoken");

module.exports = function (req, res, next) {
  try {
    const hdr = req.headers.authorization || req.headers.Authorization || "";
    if (!hdr) {
      return res.status(401).json({ code: "NO_TOKEN", msg: "Auth token missing" });
    }

    // Support "Bearer <token>" and raw token
    const parts = hdr.split(" ");
    const token = parts.length === 2 && /^Bearer$/i.test(parts[0]) ? parts[1] : hdr.trim();

    if (!token || token === "null" || token === "undefined") {
      return res.status(401).json({ code: "NO_TOKEN", msg: "Auth token missing" });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ msg: "JWT secret not configured" });
    }

    const decoded = jwt.verify(token, secret); // may throw
    req.user = { userId: decoded.userId, id: decoded.id };
    return next();
  } catch (err) {
    console.error("Auth verify error:", err?.name || err);
    if (err && err.name === "TokenExpiredError") {
      return res.status(401).json({ code: "TOKEN_EXPIRED", msg: "Access token expired" });
    }
    return res.status(401).json({ code: "TOKEN_INVALID", msg: "Invalid token" });
  }
};
