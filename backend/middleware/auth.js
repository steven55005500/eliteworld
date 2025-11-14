// backend/middleware/auth.js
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
      console.error("Auth verify error: JWT_SECRET is not configured in environment");
      return res.status(500).json({ msg: "JWT secret not configured" });
    }

    // Helpful debug log (safe-ish): token length and start/end to detect truncation/wrong value.
    // This avoids printing the whole token in logs.
    console.debug("Auth token metadata:", { len: token.length, head: token.slice(0, 8), tail: token.slice(-6) });

    jwt.verify(token, secret, (err, decoded) => {
      if (err) {
        // Log explicit error name for quicker diagnosis
        console.error("Auth verify error:", err.name, err.message);
        if (err.name === "TokenExpiredError") {
          return res.status(401).json({ code: "TOKEN_EXPIRED", msg: "Access token expired" });
        }
        // Signature / malformed errors come here (JsonWebTokenError)
        return res.status(401).json({ code: "TOKEN_INVALID", msg: "Invalid token" });
      }
      req.user = { userId: decoded.userId, id: decoded.id };
      return next();
    });
  } catch (err) {
    console.error("Auth middleware unexpected error:", err && err.stack ? err.stack : err);
    return res.status(500).json({ message: "Server error" });
  }
};
