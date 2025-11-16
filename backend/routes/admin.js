// routes/admin.js
const express = require("express");
const jwt = require("jsonwebtoken");
const router = express.Router();

// ---- Ethers v6 imports (NO ethers.utils.*) ----
const {
  Contract,
  JsonRpcProvider,
  Wallet,
  getAddress, // for validating address
  parseUnits, // for amount conversion
} = require("ethers");

/* ------------------ Load models if available ------------------ */
let User = null,
  Deposit = null,
  Setting = null,
  Withdrawal = null;
try {
  User = require("../models/User");
} catch {}
try {
  Deposit = require("../models/Deposit");
} catch {}
try {
  Setting = require("../models/Setting");
} catch {}
try {
  Withdrawal = require("../models/Withdrawal");
} catch {}

/* ------------------ Config from ENV ------------------ */
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@example.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "supersecret123";
const JWT_SECRET = process.env.JWT_SECRET || "change_me_please";
const ADMIN_AUTH =
  (process.env.ADMIN_AUTH || "on").toLowerCase() !== "off"; // on by default

/* ------------------ Auth middleware ------------------ */
function adminAuth(req, res, next) {
  if (!ADMIN_AUTH) return next(); // auth disabled for testing
  const hdr = req.headers.authorization || "";
  const token = hdr.startsWith("Bearer ") ? hdr.slice(7) : null;
  if (!token) return res.status(401).json({ message: "No token" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.role !== "admin")
      return res.status(403).json({ message: "Forbidden" });
    req.admin = payload;
    next();
  } catch (e) {
    return res.status(401).json({ message: "Invalid/expired token" });
  }
}

/* ------------------ POST /api/admin/login ------------------ */
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (email !== ADMIN_EMAIL || password !== ADMIN_PASSWORD) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const token = jwt.sign({ role: "admin", email }, JWT_SECRET, {
      expiresIn: "7d",
    });
    return res.json({ token });
  } catch (e) {
    console.error("admin/login error:", e);
    return res.status(500).json({ message: "Login failed" });
  }
});

/* ------------------ GET /api/admin/me ------------------ */
router.get("/me", adminAuth, (req, res) => {
  if (!ADMIN_AUTH)
    return res.json({ role: "admin", email: ADMIN_EMAIL, authDisabled: true });
  return res.json({ role: "admin", email: req.admin?.email || ADMIN_EMAIL });
});

/* ------------------ GET /api/admin/users ------------------ */
router.get("/users", adminAuth, async (req, res) => {
  try {
    if (!User) return res.json({ items: [], total: 0, page: 1, limit: 20 });

    const { q = "", page = 1, limit = 20, sort = "-createdAt" } = req.query;
    const pg = Math.max(1, parseInt(page, 10) || 1);
    const lim = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));

    const find = {};
    if (q) {
      const rx = new RegExp(String(q).trim(), "i");
      find.$or = [{ name: rx }, { email: rx }, { mobile: rx }, { userId: rx }];
    }

    const sortMap = {};
    if (sort) {
      const dir = sort.startsWith("-") ? -1 : 1;
      const key = sort.replace(/^-/, "");
      if (
        ["createdAt", "tradePower", "totalEarned", "name", "userId"].includes(
          key
        )
      ) {
        sortMap[key] = dir;
      } else {
        sortMap.createdAt = -1;
      }
    }

    const [items, total] = await Promise.all([
      User.find(find)
        .sort(sortMap)
        .skip((pg - 1) * lim)
        .limit(lim)
        .select("userId name email mobile tradePower totalEarned createdAt"),
      User.countDocuments(find),
    ]);

    res.json({ items, total, page: pg, limit: lim });
  } catch (e) {
    console.error("admin/users error:", e);
    res.status(500).json({ message: "Users fetch error" });
  }
});

/* ------------------ GET /api/admin/deposits (LIST) ------------------ */
/**
 * Supports query params:
 *  - page, limit, q, status (pending|confirmed|rejected), method (e.g. manual), from, to, sort
 */
router.get("/deposits", adminAuth, async (req, res) => {
  try {
    if (!Deposit) return res.json({ items: [], total: 0, page: 1, limit: 20 });

    const {
      q = "",
      page = 1,
      limit = 20,
      status = "",
      method = "",
      from,
      to,
      sort = "-createdAt",
    } = req.query;

    const pg = Math.max(1, parseInt(page, 10) || 1);
    const lim = Math.max(1, Math.min(200, parseInt(limit, 10) || 20));

    const find = {};
    if (q) {
      const rx = new RegExp(String(q).trim(), "i");
      find.$or = [
        { txnId: rx },
        { ref: rx },
        { userId: rx },
        { wallet: rx },
        { "user.email": rx },
        { "user.name": rx },
      ];
    }

    if (status && ["pending", "confirmed", "rejected"].includes(status)) {
      find.status = status;
    }

    if (method && typeof method === "string") {
      // e.g., method=manual or method=onchain
      find.method = method;
    }

    if (from || to) {
      find.createdAt = {};
      if (from) {
        const d = new Date(from);
        if (!isNaN(d)) find.createdAt.$gte = d;
      }
      if (to) {
        const d = new Date(to);
        if (!isNaN(d)) {
          d.setHours(23, 59, 59, 999);
          find.createdAt.$lte = d;
        }
      }
      if (Object.keys(find.createdAt).length === 0) delete find.createdAt;
    }

    const sortMap = {};
    if (sort) {
      const dir = sort.startsWith("-") ? -1 : 1;
      const key = sort.replace(/^-/, "");
      if (["createdAt", "amount", "status"].includes(key)) sortMap[key] = dir;
      else sortMap.createdAt = -1;
    }

    const [items, total] = await Promise.all([
      Deposit.find(find).sort(sortMap).skip((pg - 1) * lim).limit(lim).lean(),
      Deposit.countDocuments(find),
    ]);

    res.json({ items, total, page: pg, limit: lim });
  } catch (e) {
    console.error("admin/deposits list error:", e);
    res.status(500).json({ message: "Deposits fetch error" });
  }
});

/* ------------------ GET single deposit ------------------ */
router.get("/deposits/:id", adminAuth, async (req, res) => {
  try {
    if (!Deposit) return res.status(500).json({ message: "Deposit model missing" });
    const doc = await Deposit.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ message: "Not found" });
    res.json(doc);
  } catch (e) {
    console.error("admin/deposits get error:", e);
    res.status(500).json({ message: "Failed to fetch deposit" });
  }
});

/* ------------------ POST /api/admin/deposits/:id/approve ------------------ */
router.post("/deposits/:id/approve", adminAuth, async (req, res) => {
  try {
    if (!Deposit) return res.status(500).json({ message: "Deposit model missing" });
    if (!User) return res.status(500).json({ message: "User model missing" });

    const d = await Deposit.findOneAndUpdate(
      { _id: req.params.id, status: "pending" },
      { $set: { status: "confirmed", processedAt: new Date(), note: "Confirmed by admin" } },
      { new: true }
    );

    if (!d) {
      const current = await Deposit.findById(req.params.id).lean();
      if (!current) return res.status(404).json({ message: "Not found" });
      return res.status(400).json({ message: `Cannot approve deposit in status ${current.status}` });
    }

    // credit user
    try {
      const amt = Number(d.amount || 0);
      if (amt > 0) {
        await User.updateOne({ userId: d.userId }, { $inc: { totalEarned: amt } });
      }
    } catch (uErr) {
      console.error("Failed to credit user after deposit confirm:", uErr);
      return res.json({
        message: "Deposit confirmed but failed to credit user balance.",
        deposit: d,
        userCreditError: String(uErr),
      });
    }

    res.json({ message: "Deposit confirmed.", deposit: d });
  } catch (e) {
    console.error("admin/deposits approve error:", e);
    res.status(500).json({ message: "Approve failed" });
  }
});

/* ------------------ POST /api/admin/deposits/:id/reject ------------------ */
router.post("/deposits/:id/reject", adminAuth, async (req, res) => {
  try {
    if (!Deposit) return res.status(500).json({ message: "Deposit model missing" });
    const { note } = req.body || {};

    const d = await Deposit.findById(req.params.id);
    if (!d) return res.status(404).json({ message: "Not found" });
    if (d.status === "rejected") return res.status(400).json({ message: "Already rejected" });
    if (d.status === "confirmed") return res.status(400).json({ message: "Cannot reject a confirmed deposit" });

    d.status = "rejected";
    d.note = note || (d.note ? `${d.note} | Rejected by admin` : "Rejected by admin");
    d.processedAt = new Date();
    await d.save();

    res.json({ message: "Deposit rejected.", deposit: d });
  } catch (e) {
    console.error("admin/deposits reject error:", e);
    res.status(500).json({ message: "Reject failed" });
  }
});

/* ------------------ POST /api/admin/deposits/manual (enhanced) ------------------ */
/* ------------------ CHAIN / PROVIDER HELPERS (add if not present) ------------------ */

/* Provider helper for rpc calls */
function getProvider() {
  const rpc = process.env.BSC_RPC_URL;
  if (!rpc) {
    console.error("verify-tx/getProvider: missing BSC_RPC_URL env");
    throw new Error("Missing BSC_RPC_URL");
  }
  return new JsonRpcProvider(rpc);
}

/* ------------------ GET /api/admin/deposits/verify-tx?hash=0x... ------------------ */
/**
 * Returns:
 * {
 *   found: true/false,
 *   status: "success"|"pending"|"failed"|"not_found",
 *   confirmations: number,
 *   blockNumber: number | null,
 *   meta: { gasUsed, cumulativeGasUsed, ... } | null
 * }
 */
// GET /api/admin/deposits/verify-tx?hash=0x...
// verbose verify-tx (drop-in replacement)
router.get("/deposits/verify-tx", adminAuth, async (req, res) => {
  const hash = String(req.query.hash || "").trim();
  if (!hash) return res.status(400).json({ message: "hash required" });

  // defensive: provider creation
  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    console.error("verify-tx: getProvider() failed:", err && err.stack ? err.stack : err);
    return res.status(500).json({ message: "RPC provider not configured", detail: String(err?.message || err) });
  }

  // Try to fetch receipt
  try {
    console.info("verify-tx: querying txReceipt for", hash);
    const receipt = await provider.getTransactionReceipt(hash);
    if (!receipt) {
      // try getTransaction
      console.info("verify-tx: receipt not found, trying getTransaction");
      try {
        const tx = await provider.getTransaction(hash);
        if (!tx) {
          console.info("verify-tx: tx not found at all");
          return res.json({ found: false, status: "not_found" });
        } else {
          console.info("verify-tx: tx found but not mined");
          return res.json({ found: true, status: "pending", confirmations: 0, blockNumber: null, meta: null });
        }
      } catch (txErr) {
        console.error("verify-tx: provider.getTransaction error:", txErr && txErr.stack ? txErr.stack : txErr);
        return res.status(500).json({ message: "Failed to query transaction", detail: String(txErr?.message || txErr) });
      }
    }

    // receipt exists
    try {
      const latest = await provider.getBlockNumber();
      const confs = Math.max(0, latest - (receipt.blockNumber || 0) + 1);
      const success = receipt.status === 1;
      const meta = {
        gasUsed: receipt.gasUsed?.toString?.() || null,
        cumulativeGasUsed: receipt.cumulativeGasUsed?.toString?.() || null,
        logsCount: receipt.logs?.length ?? 0,
      };
      console.info("verify-tx: receipt processed", { hash, block: receipt.blockNumber, confirmations: confs, success });
      return res.json({
        found: true,
        status: success ? "success" : "failed",
        confirmations: confs,
        blockNumber: receipt.blockNumber,
        meta,
      });
    } catch (procErr) {
      console.error("verify-tx: processing receipt failed:", procErr && procErr.stack ? procErr.stack : procErr);
      return res.status(500).json({ message: "Failed to process receipt", detail: String(procErr?.message || procErr) });
    }
  } catch (outerErr) {
    console.error("verify-tx: outer error:", outerErr && outerErr.stack ? outerErr.stack : outerErr);
    return res.status(500).json({ message: "Internal verify error", detail: String(outerErr?.message || outerErr) });
  }
});


/* ------------------ POST /api/admin/deposits/manual (enhanced) ------------------ */
// Replace your existing handler with this updated one
router.post("/deposits/manual", adminAuth, async (req, res) => {
  try {
    if (!Deposit) return res.status(500).json({ message: "Deposit model missing" });
    if (!User) return res.status(500).json({ message: "User model missing" });

    const {
      userId,
      amount,
      currency = "USDT",
      note = "",
      method = "manual",
      txHash,   // note: client may send `txnHash` or `txHash`. we'll normalize below.
      txMeta,
    } = req.body || {};

    // accept either txHash or txnHash in body
    const hashFromBody = txHash || req.body?.txnHash || null;

    if (!userId) return res.status(400).json({ message: "userId required" });
    const amt = Number(amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ message: "Invalid amount" });

    // verify user exists
    const user = await User.findOne({ userId }).select("userId name email").lean();
    if (!user) return res.status(404).json({ message: "User not found" });

    // Normalize txHash
    const hash = hashFromBody ? String(hashFromBody).trim() : null;

    // If txHash provided -> check existing deposit to enforce idempotency (search by DB field txHash)
    if (hash) {
      const existing = await Deposit.findOne({ txHash: hash }).lean();
      if (existing) {
        // If metadata mismatch -> require manual review
        if (String(existing.userId) !== String(userId) || Number(existing.amount) !== amt) {
          return res.status(422).json({
            message: "txHash already used with different user or amount — manual review required",
            existing,
            attempted: { userId, amount: amt },
          });
        }

        // If already confirmed -> don't create again
        if (existing.status === "confirmed") {
          return res.status(409).json({ message: "Deposit with this txHash already processed", deposit: existing });
        }

        // If pending (or other) -> return existing to avoid duplicate
        return res.status(200).json({ message: "Deposit with this txHash already exists", deposit: existing });
      }
    }

    // Decide initial status depending on txHash verification
    let initialStatus = "confirmed";
    let noteSuffix = "";
    if (hash) {
      // try to verify on-chain
      try {
        const provider = getProvider(); // must exist and return JsonRpcProvider
        const receipt = await provider.getTransactionReceipt(hash);
        if (!receipt) {
          // tx not mined / not found -> set pending and flag
          initialStatus = "pending";
          noteSuffix = " | tx not mined or not found";
        } else {
          // mined -> check status
          if (receipt.status === 1) {
            initialStatus = "confirmed";
            noteSuffix = ` | tx confirmed (block ${receipt.blockNumber})`;
          } else {
            initialStatus = "pending";
            noteSuffix = ` | tx mined but failed (block ${receipt.blockNumber})`;
          }
        }
      } catch (verErr) {
        console.error("tx verify inner error:", verErr);
        initialStatus = "pending";
        noteSuffix = " | tx verify error";
      }
    } else {
      // no txHash -> default behavior: immediately confirm (you can change to 'pending' if you prefer)
      initialStatus = "confirmed";
    }

    const now = new Date();
    const depObj = {
      userId: user.userId,
      amount: amt,
      currency,
      method: method || (hash ? "manual_with_tx" : "manual"),
      status: initialStatus,
      note: (note || "") + noteSuffix,
      processedAt: initialStatus === "confirmed" ? now : null,
      createdAt: now,
      adminCreated: req.admin?.email || "admin",
      txHash: hash,
      txMeta: txMeta || null,
    };

    // Attempt to insert — race conditions handled by catching duplicate-key
    let created;
    try {
      created = await Deposit.create(depObj);
    } catch (e) {
      // duplicate-key (race) — find the existing and return it
      if (e && (e.code === 11000 || e.code === 11001)) {
        const existing = await Deposit.findOne({ txHash: depObj.txHash }).lean();
        return res.status(409).json({ message: "Duplicate txHash (insert prevented)", deposit: existing });
      }
      throw e;
    }

    // credit only if confirmed
    if (initialStatus === "confirmed") {
      try {
        await User.updateOne({ userId }, { $inc: { totalEarned: amt } });
      } catch (uErr) {
        console.error("Failed to credit user after manual deposit:", uErr);
        return res.json({
          message: "Deposit created but failed to credit user balance.",
          deposit: created,
          userCreditError: String(uErr),
        });
      }
      return res.status(201).json({ message: "Manual deposit created & credited.", deposit: created });
    } else {
      // deposit created but not credited — admin must review/confirm later
      return res.status(201).json({ message: "Manual deposit created (pending/flagged). Verify tx or confirm later.", deposit: created });
    }
  } catch (e) {
    console.error("admin/deposits manual create error:", e && e.stack ? e.stack : e);
    res.status(500).json({ message: "Manual deposit create failed", detail: String(e.message || e) });
  }
});

/* ------------------ GET /api/admin/deposits/summary (robust) ------------------ */
router.get("/deposits/summary", adminAuth, async (_req, res) => {
  try {
    if (!Deposit) {
      console.warn("deposits/summary: Deposit model not found");
      return res.json({ total: 0, count: 0 });
    }

    // Use aggregation but coerce amount to number to avoid type issues
    const pipeline = [
      { $project: { amount: { $toDouble: { $ifNull: ["$amount", 0] } } } },
      { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ];

    const [sum] = await Deposit.aggregate(pipeline).allowDiskUse(true);

    const total = typeof sum?.total === "number" ? sum.total : Number(sum?.total || 0);
    const count = Number(sum?.count || 0);

    return res.json({ total, count });
  } catch (e) {
    // detailed logging for Railway/Heroku etc.
    console.error("admin/deposits/summary error:", e && e.stack ? e.stack : e);
    // return safe response so frontend doesn't blow up
    res.status(500).json({ message: "Deposit summary error", detail: String(e.message || e) });
  }
});

/* ------------------ GET /api/admin/roi/summary ------------------ */
router.get("/roi/summary", adminAuth, async (_req, res) => {
  try {
    if (!User) return res.json({ total: 0 });
    const [sum] = await User.aggregate([{ $group: { _id: null, total: { $sum: "$totalEarned" } } }]);
    res.json({ total: sum?.total || 0 });
  } catch (e) {
    console.error("admin/roi/summary error:", e);
    res.status(500).json({ message: "ROI summary error" });
  }
});

/* ------------------ GET /api/admin/settings ------------------ */
router.get("/settings", adminAuth, async (_req, res) => {
  try {
    const defaults = { roiDefault: 5.5, slab20: 6.0, slab300: 6.5, maxROIDays: 20 };
    if (!Setting) return res.json(defaults);
    const doc = await Setting.findOne({ key: "core" });
    return res.json(doc?.value || defaults);
  } catch (e) {
    console.error("admin/settings GET error:", e);
    res.status(500).json({ message: "Failed to fetch settings" });
  }
});

/* ------------------ PUT /api/admin/settings ------------------ */
router.put("/settings", adminAuth, async (req, res) => {
  try {
    const value = req.body || {};
    if (!Setting) return res.json(value);
    const doc = await Setting.findOneAndUpdate({ key: "core" }, { $set: { value } }, { upsert: true, new: true });
    return res.json(doc.value || {});
  } catch (e) {
    console.error("admin/settings PUT error:", e);
    res.status(500).json({ message: "Failed to save settings" });
  }
});

/* ------------------ POST /api/admin/roi/run ------------------ */
router.post("/roi/run", adminAuth, async (_req, res) => {
  try {
    if (!User) return res.json({ ok: true, processed: 0 });
    const now = new Date();
    const result = await User.updateMany({ "roiLots.0": { $exists: true } }, { $set: { lastSettlement: now } });
    return res.json({
      ok: true,
      processed: result?.modifiedCount || 0,
      note: "Minimal ROI run: updated lastSettlement only. Plug real settle logic here.",
    });
  } catch (e) {
    console.error("admin/roi/run error:", e);
    res.status(500).json({ message: "Failed to run ROI" });
  }
});

/* ------------------ WITHDRAWALS LIST & ACTIONS ------------------ */
router.get("/withdrawals", adminAuth, async (req, res) => {
  try {
    if (!Withdrawal) return res.json({ items: [], total: 0, page: 1, limit: 20 });

    const { status = "pending", page = 1, limit = 20, q = "" } = req.query;
    const pg = Math.max(1, parseInt(page, 10) || 1);
    const lim = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));

    const find = {};
    if (status && ["pending", "approved", "rejected", "paid"].includes(status)) {
      find.status = status;
    }
    if (q) {
      const rx = new RegExp(String(q).trim(), "i");
      find.$or = [{ userId: rx }, { wallet: rx }];
    }

    const [items, total] = await Promise.all([
      Withdrawal.find(find).sort({ createdAt: 1 }).skip((pg - 1) * lim).limit(lim),
      Withdrawal.countDocuments(find),
    ]);

    res.json({ items, total, page: pg, limit: lim });
  } catch (e) {
    console.error("admin/withdrawals list error:", e);
    res.status(500).json({ message: "Withdrawals fetch error" });
  }
});

/* ------------------ CHAIN HELPERS (BSC USDT BEP-20, v6) ------------------ */
const ERC20_ABI = [
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 value) returns (bool)",
];

function getBscWallet() {
  const rpc = process.env.BSC_RPC_URL;
  const pk = process.env.ADMIN_PRIVATE_KEY;
  if (!rpc || !pk) throw new Error("Missing BSC_RPC_URL or ADMIN_PRIVATE_KEY");
  const provider = new JsonRpcProvider(rpc);
  const wallet = new Wallet(pk, provider);
  return { provider, wallet };
}

async function getUsdtContract() {
  const { wallet } = getBscWallet();
  const tokenAddr = process.env.USDT_BSC_CONTRACT;
  if (!tokenAddr) throw new Error("Missing USDT_BSC_CONTRACT");
  return new Contract(tokenAddr, ERC20_ABI, wallet);
}

async function getTokenDecimals(token) {
  try {
    const d = await token.decimals();
    return Number(d);
  } catch {
    return Number(process.env.USDT_DECIMALS || 18);
  }
}

function isAddr(a) {
  try {
    getAddress(a);
    return true;
  } catch {
    return false;
  }
}

/** Send USDT (BEP-20) on BSC, returns {hash, meta, confirmations, paidBy} */
async function sendUsdtBep20(to, amountHuman) {
  const token = await getUsdtContract();
  const decimals = await getTokenDecimals(token);
  const amount = parseUnits(String(amountHuman), decimals);

  // Runner = signer in v6
  const adminAddr = await token.runner.getAddress();
  const adminBal = await token.balanceOf(adminAddr);
  if (adminBal < amount) {
    throw new Error("Admin USDT balance is insufficient");
  }

  const tx = await token.transfer(to, amount);
  const conf = Number(process.env.CHAIN_CONFIRMATIONS || 1);
  const rcpt = await tx.wait(conf);

  return {
    hash: rcpt?.hash || tx?.hash,
    meta: {
      blockNumber: rcpt?.blockNumber,
      gasUsed: rcpt?.gasUsed?.toString?.() || null,
      cumulativeGasUsed: rcpt?.cumulativeGasUsed?.toString?.() || null,
      status: rcpt?.status,
    },
    confirmations: conf,
    paidBy: adminAddr,
  };
}

/* ------------------ WITHDRAWAL ACTIONS (approve/reject/mark-paid) ------------------ */
// POST /api/admin/withdrawals/:id/approve  => pending -> approved -> paid (with real txHash)
router.post("/withdrawals/:id/approve", adminAuth, async (req, res) => {
  try {
    if (!Withdrawal) return res.status(500).json({ message: "Withdrawal model missing" });

    // 1) Lock: pending -> approved (prevent double pay)
    const w = await Withdrawal.findOneAndUpdate(
      { _id: req.params.id, status: "pending" },
      { $set: { status: "approved", processedAt: new Date(), note: "Approved: preparing on-chain payout" } },
      { new: true }
    );

    if (!w) {
      const current = await Withdrawal.findById(req.params.id).lean();
      if (!current) return res.status(404).json({ message: "Not found" });
      return res.status(400).json({ message: `Cannot approve from status ${current.status}` });
    }

    // 2) Validate wallet & amount
    const to = String(w.wallet || "").trim();
    const amt = Number(w.amount || 0);
    if (!isAddr(to)) {
      await Withdrawal.findByIdAndUpdate(w._id, { $set: { status: "pending", note: "Invalid BSC address" } });
      return res.status(400).json({ message: "Invalid BSC address (0x...)" });
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      await Withdrawal.findByIdAndUpdate(w._id, { $set: { status: "pending", note: "Invalid amount" } });
      return res.status(400).json({ message: "Invalid amount" });
    }

    // 3) Real on-chain transfer (full amount, no fee)
    let result;
    try {
      result = await sendUsdtBep20(to, amt); // {hash, meta, confirmations, paidBy}
    } catch (chainErr) {
      console.error("On-chain payout failed:", chainErr);
      await Withdrawal.findByIdAndUpdate(w._id, {
        $set: { status: "pending", note: `Chain error: ${chainErr.message || String(chainErr)}` }
      });
      return res.status(500).json({ message: "On-chain payout failed. Reverted to pending." });
    }

    // 4) Mark as paid with real tx hash and meta
    const paid = await Withdrawal.findByIdAndUpdate(
      w._id,
      {
        $set: {
          status: "paid",
          txHash: result.hash,
          processedAt: new Date(),
          note: "Paid on-chain (BSC USDT)",
          tokenContract: process.env.USDT_BSC_CONTRACT || null,
          confirmations: Number(result.confirmations || 0),
          paidBy: result.paidBy || null,
          txMeta: result.meta || null,
        }
      },
      { new: true }
    );

    return res.json({ message: "Approved & paid on-chain.", withdrawal: paid });
  } catch (e) {
    console.error("admin/withdrawals approve->paid error:", e);
    res.status(500).json({ message: "Approve failed" });
  }
});

// POST /api/admin/withdrawals/:id/reject
router.post("/withdrawals/:id/reject", adminAuth, async (req, res) => {
  try {
    if (!Withdrawal) return res.status(500).json({ message: "Withdrawal model missing" });
    if (!User) return res.status(500).json({ message: "User model missing" });

    const { note } = req.body || {};
    const w = await Withdrawal.findById(req.params.id);
    if (!w) return res.status(404).json({ message: "Not found" });
    if (!["pending", "approved"].includes(w.status)) {
      return res.status(400).json({ message: `Cannot reject from status ${w.status}` });
    }

    // refund original amount to user's app balance
    await User.updateOne({ userId: w.userId }, { $inc: { totalEarned: +Number(w.amount || 0) } });

    w.status = "rejected";
    w.note = note || w.note;
    w.processedAt = new Date();
    await w.save();

    res.json({ message: "Rejected and amount refunded to user balance.", withdrawal: w });
  } catch (e) {
    console.error("admin/withdrawals reject error:", e);
    res.status(500).json({ message: "Reject failed" });
  }
});

// POST /api/admin/withdrawals/:id/mark-paid
router.post("/withdrawals/:id/mark-paid", adminAuth, async (req, res) => {
  try {
    if (!Withdrawal) return res.status(500).json({ message: "Withdrawal model missing" });

    const { txHash, note } = req.body || {};
    const w = await Withdrawal.findById(req.params.id);
    if (!w) return res.status(404).json({ message: "Not found" });
    if (w.status !== "approved") {
      return res.status(400).json({ message: `Only approved can be marked paid (current: ${w.status})` });
    }
    if (!txHash) {
      return res.status(400).json({ message: "txHash required to mark as paid" });
    }

    w.status = "paid";
    w.txHash = txHash;
    w.note = note || w.note;
    w.processedAt = new Date();
    await w.save();

    res.json({ message: "Marked as paid.", withdrawal: w });
  } catch (e) {
    console.error("admin/withdrawals mark-paid error:", e);
    res.status(500).json({ message: "Mark-paid failed" });
  }
});

module.exports = router;
