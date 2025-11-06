// middleware/auth.js
const jwt = require("jsonwebtoken");

module.exports = function (req, res, next) {
  try {
    // read header (case-insensitive)
    const hdr = req.headers["authorization"] || req.headers["Authorization"];
    if (!hdr) return res.status(401).json({ msg: "No Authorization header" });

    // support both "Bearer <token>" and raw token
    const parts = hdr.split(" ");
    const token = parts.length === 2 && /^Bearer$/i.test(parts[0]) ? parts[1] : hdr.trim();

    // quick rejects
    if (!token || token === "null" || token === "undefined")
      return res.status(401).json({ msg: "Token missing" });

    // need secret
    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(500).json({ msg: "JWT secret not configured" });

    // verify
    const decoded = jwt.verify(token, secret); // throws if bad
    // attach to req
    req.user = { userId: decoded.userId, id: decoded.id };
    return next();
  } catch (err) {
    console.error("Invalid token:", err);
    return res.status(401).json({ msg: "Invalid or expired token" });
  }
};
