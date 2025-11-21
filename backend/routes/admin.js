// routes/admin.js
const express = require("express");
const jwt = require("jsonwebtoken");
const router = express.Router();
const mongoose = require("mongoose");
const { Types } = mongoose;
const { settleUserLots, makeNewLotForDeposit, lotView } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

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

 if (status && ["pending", "on_chain_confirmed", "confirmed", "rejected"].includes(status)) {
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

/* ------------------ Provider helper for RPC calls ------------------ */
function getProvider() {
  const rpc = process.env.BSC_RPC_URL;
  if (!rpc) {
    console.error("getProvider: missing BSC_RPC_URL env");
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
// Keep verify-tx ABOVE the :id route so fixed path matches first
router.get("/deposits/verify-tx", adminAuth, async (req, res) => {
  try {
    const hash = String(req.query.hash || "").trim();
    if (!hash) return res.status(400).json({ message: "hash required" });

    let provider;
    try {
      provider = getProvider();
    } catch (e) {
      console.error("verify-tx: getProvider failed:", e && e.stack ? e.stack : e);
      return res.status(500).json({ message: "RPC provider not configured", detail: String(e?.message || e) });
    }

    // 1) Try receipt first (most reliable)
    let receipt = null;
    try {
      receipt = await provider.getTransactionReceipt(hash);
    } catch (rErr) {
      console.error("verify-tx: getTransactionReceipt threw:", String(rErr));
      // continue to try getTransaction below
    }

    // 2) If no receipt -> try getTransaction (may be unmined)
    if (!receipt) {
      try {
        const tx = await provider.getTransaction(hash);
        if (!tx) {
          return res.json({ found: false, status: "not_found" });
        }
        return res.json({ found: true, status: "pending", confirmations: 0, blockNumber: null, meta: null });
      } catch (tErr) {
        console.error("verify-tx: getTransaction failed:", String(tErr));
        return res.status(500).json({ message: "Failed to query transaction", detail: String(tErr) });
      }
    }

    // 3) Receipt exists -> compute confirmations & meta
    try {
      const latest = await provider.getBlockNumber();
      const confs = Math.max(0, latest - (receipt.blockNumber || 0) + 1);
      const success = receipt.status === 1;
      const meta = {
        gasUsed: receipt.gasUsed?.toString?.() ?? null,
        cumulativeGasUsed: receipt.cumulativeGasUsed?.toString?.() ?? null,
        logs: receipt.logs?.length ?? 0,
      };
      return res.json({
        found: true,
        status: success ? "success" : "failed",
        confirmations: confs,
        blockNumber: receipt.blockNumber,
        meta,
      });
    } catch (finalErr) {
      console.error("verify-tx: final processing failed:", String(finalErr));
      return res.status(500).json({ message: "Failed to process receipt", detail: String(finalErr) });
    }
  } catch (e) {
    console.error("verify-tx error:", e && e.stack ? e.stack : e);
    return res.status(500).json({ message: "Internal error", detail: String(e?.message || e) });
  }
});



/* ------------------ GET /api/admin/deposits/summary (robust) ------------------ */
router.get("/deposits/summary", adminAuth, async (_req, res) => {
  try {
    if (!Deposit) {
      console.warn("deposits/summary: Deposit model not found");
      return res.json({ total: 0, count: 0 });
    }

    const pipeline = [
      { $project: { amount: { $toDouble: { $ifNull: ["$amount", 0] } } } },
      { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ];

    const [sum] = await Deposit.aggregate(pipeline).allowDiskUse(true);

    const total =
      typeof sum?.total === "number" ? sum.total : Number(sum?.total || 0);
    const count = Number(sum?.count || 0);

    return res.json({ total, count });
  } catch (e) {
    console.error(
      "admin/deposits/summary error:",
      e && e.stack ? e.stack : e
    );
    res.status(500).json({
      message: "Deposit summary error",
      detail: String(e.message || e),
    });
  }
});

/* ------------------ GET single deposit (safe) ------------------ */
router.get("/deposits/:id", adminAuth, async (req, res) => {
  try {
    const id = String(req.params.id || "").trim();

    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid deposit id" });
    }

    if (!Deposit)
      return res.status(500).json({ message: "Deposit model missing" });
    const doc = await Deposit.findById(id).lean();
    if (!doc) return res.status(404).json({ message: "Not found" });
    res.json(doc);
  } catch (e) {
    console.error(
      "admin/deposits get error:",
      e && e.stack ? e.stack : e
    );
    res.status(500).json({ message: "Failed to fetch deposit" });
  }
});


/* ------------------ GET single deposit (safe) ------------------ */
router.get("/deposits/:id", adminAuth, async (req, res) => {
  try {
    const id = String(req.params.id || "").trim();

    // If the id isn't a valid ObjectId, return 400 so fixed routes (verify-tx) aren't swallowed
    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid deposit id" });
    }

    if (!Deposit) return res.status(500).json({ message: "Deposit model missing" });
    const doc = await Deposit.findById(id).lean();
    if (!doc) return res.status(404).json({ message: "Not found" });
    res.json(doc);
  } catch (e) {
    console.error("admin/deposits get error:", e && e.stack ? e.stack : e);
    res.status(500).json({ message: "Failed to fetch deposit" });
  }
});

/* ------------------ POST /api/admin/deposits/:id/approve ------------------ */
/* ------------------ POST /api/admin/deposits/:id/approve ------------------ */
router.post("/deposits/:id/approve", adminAuth, async (req, res) => {
  const depositId = req.params.id;
  const adminEmail = req.admin?.email || (process.env.ADMIN_EMAIL || "admin");

  const session = await mongoose.startSession();

  try {
    if (!Deposit) throw new Error("Deposit model missing");
    if (!User) throw new Error("User model missing");

    // 1) Find & lock deposit (allow pending or on_chain_confirmed)
    const d = await Deposit.findOneAndUpdate(
      { _id: depositId, status: { $in: ["pending", "on_chain_confirmed"] } },
      {
        $set: {
          status: "confirmed",
          processedAt: new Date(),
          note: "Confirmed by admin",
          adminConfirmedBy: adminEmail,
          adminConfirmedAt: new Date()
        }
      },
      { new: true }
    );

    if (!d) {
      // nothing to approve (maybe wrong status / nonexistent)
      const current = await Deposit.findById(depositId).lean();
      if (!current) {
        return res.status(404).json({ message: "Not found" });
      }
      return res.status(400).json({ message: `Cannot approve deposit in status ${current.status}`, deposit: current });
    }

    // If already credited -> idempotent success
    if (d.credited) {
      return res.json({ message: "Already credited", deposit: d });
    }

    // Load user (non-session read is fine here)
    const user = await User.findOne({ userId: d.userId });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Settle user's lots first (same as user flow)
    // NOTE: settleUserLots may mutate user.roiLots / totalEarned etc.
   let preSettle;
try {
  preSettle = await settleUserLots(user, { dryRun: true });
} catch (settleErr) {
      console.error("settleUserLots failed during admin approve:", settleErr);
      preSettle = { totalCredited: 0 };
    }

    // Prepare credit values
// Prepare credit values
const amt = Number(d.amount || 0);
const preTP = Number(user.tradePower || 0);

// COUNT prior deposits EXCLUDING the current deposit (important for admin/manual flows)
const priorDeposits = await Deposit.countDocuments({
  userId: user.userId,
  _id: { $ne: d._id }
});

console.log('[ADMIN APPROVE] depositId=', String(d._id), 'userId=', user.userId, 'priorDeposits(excluding current)=', priorDeposits);

    // Start transaction for DB writes that must be atomic (Deposit + User credit + lots creation)
    session.startTransaction();
    try {
      // 1) create / update deposit record definitive fields (mark credited)
      const updated = await Deposit.findByIdAndUpdate(d._id, {
        $set: {
          status: "confirmed",
          processedAt: new Date(),
          credited: true,
          creditedAt: new Date(),
          adminConfirmedBy: adminEmail,
          adminConfirmedAt: new Date(),
        }
      }, { new: true, session });

      // 2) credit totalEarned (same as user finalize)
     

      // 3) pay referrals (best-effort) — do outside session if the function writes independently;
      //    but we'll call it here and catch errors to avoid aborting transaction on referral failures.
      try {
        await payReferralOnDeposit(user, amt, { priorDeposits });
      } catch (refErr) {
        console.error("payReferralOnDeposit failed (admin approve):", refErr);
        // don't abort the whole flow for referral errors
      }

      // 4) bump tradePower + create new lot (use same makeNewLotForDeposit util)
      //    load user doc inside the session to update atomically
           // load user doc inside the session to update atomically
      const userDoc = await User.findOne({ userId: user.userId }).session(session);
      if (!userDoc) throw new Error("User vanished while approving deposit");

      // APPLY any pending ROI credits first (this mutates userDoc.totalEarned and lot fields)
      try {
        await settleUserLots(userDoc, { session, dryRun: false, skipSave: true });
        // persist changes (settleUserLots with skipSave=true won't save; we handle saving below)
      } catch (settleErrInner) {
        console.error("settleUserLots failed during admin approve (apply):", settleErrInner);
        // proceed — do not abort whole flow; admin can retry if needed
      }

      // Now bump tradePower + persist
      userDoc.tradePower = Math.round((Number(userDoc.tradePower || 0) + amt) * 1e4) / 1e4;
      if (priorDeposits === 0 && !userDoc.isFirstPurchaseDone) {
  userDoc.isFirstPurchaseDone = true;
  userDoc.isFirstPurchaseDone = true;
  console.log('[ADMIN APPROVE] marking isFirstPurchaseDone for', userDoc.userId);
}

      await userDoc.save({ session });

      // create lot for deposit (this util may mutate userDoc.roiLots in-memory)
      try {
        makeNewLotForDeposit(userDoc, amt, { baseTP: preTP });
        await userDoc.save({ session });
      } catch (lotErr) {
        console.error("makeNewLotForDeposit failed during admin approve:", lotErr);
      }


      await session.commitTransaction();
      session.endSession();

      // return fresh data (read user fresh)
      const freshUser = await User.findOne({ userId: user.userId });
      const freshDeposit = await Deposit.findById(updated._id).lean();

      return res.json({
        message: "Deposit confirmed and credited (admin).",
        deposit: freshDeposit,
        tradePower: Number((freshUser.tradePower || 0).toFixed(4)),
        totalEarned: Number((freshUser.totalEarned || 0).toFixed(4)),
        creditedOnSettle: preSettle?.totalCredited || 0,
        lots: (freshUser?.roiLots || []).map(lot => (typeof lotView === "function" ? lotView(lot) : lot))
      });
    } catch (txErr) {
      await session.abortTransaction();
      session.endSession();
      console.error("Transaction failed during admin approve:", txErr);
      return res.status(500).json({ message: "Approve failed (transaction)", detail: String(txErr?.message || txErr) });
    }
  } catch (err) {
    console.error("admin/deposits approve error:", err);
    if (session.inTransaction()) {
      try { await session.abortTransaction(); } catch (_) {}
      try { session.endSession(); } catch (_) {}
    }
    return res.status(500).json({ message: "Approve failed", detail: String(err?.message || err) });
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
/* ------------------ POST /api/admin/deposits/manual (auto-credit on verified on-chain transfer) ------------------ */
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
      txHash,   // accept txHash
      txMeta,
      autoCredit = false, // manual override (trusted gateway)
    } = req.body || {};


    // 🔹 Yahan se change: fake / khali hash ignore karo
    let hashFromBody = (txHash || req.body?.txnHash || "").trim();

    // sirf real 0x... waale hash ko hi use karo (66 chars)
    const isProbablyRealHash =
      hashFromBody.startsWith("0x") && hashFromBody.length === 66;

    const hash = isProbablyRealHash ? hashFromBody : null;

    if (!userId) return res.status(400).json({ message: "userId required" });
    const amt = Number(amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ message: "Invalid amount" });

    // verify user exists
    const user = await User.findOne({ userId }).select("userId name email").lean();
    if (!user) return res.status(404).json({ message: "User not found" });

 
    // Idempotency: if txHash already exists
    if (hash) {
      const existing = await Deposit.findOne({ txHash: hash }).lean();
      if (existing) {
        if (String(existing.userId) !== String(userId) || Number(existing.amount) !== amt) {
          return res.status(422).json({
            message: "txHash already used with different user or amount — manual review required",
            existing,
            attempted: { userId, amount: amt },
          });
        }
        if (existing.status === "confirmed" || existing.credited) {
          return res.status(200).json({ message: "Deposit with this txHash already processed", deposit: existing });
        }
        return res.status(200).json({ message: "Deposit with this txHash already exists", deposit: existing });
      }
    }

    // default initial status
    let initialStatus = "pending";
    let noteSuffix = "";

    let receipt = null;
    let matchedTransfer = null;

    if (hash) {
      try {
        const provider = getProvider();

        // Try to get receipt
        receipt = await provider.getTransactionReceipt(hash);

        if (!receipt) {
          initialStatus = "pending";
          noteSuffix = " | tx not mined or not found";
        } else {
          if (receipt.status === 1) {
            // receipt found + success -> try to find Transfer log to admin custody address
            // We need the token contract address and admin/custody address
            const tokenAddr = (process.env.USDT_BSC_CONTRACT || "").toLowerCase();
            if (!tokenAddr) {
              // can't validate logs without token addr, leave pending
              initialStatus = "pending";
              noteSuffix = " | tx confirmed but token contract not configured";
            } else {
              // normalize adminAddr (who receives funds)
              // get admin wallet address (from getBscWallet wrapper)
              let adminAddr = null;
              try {
                const { wallet } = getBscWallet(); // uses JsonRpcProvider + Wallet
                adminAddr = (await wallet.getAddress()).toLowerCase();
              } catch (waErr) {
                console.error("Failed to get admin wallet address for log verification:", waErr);
                adminAddr = null;
              }

              // Search receipt.logs for Transfer to adminAddr from user (or any from)
              // Transfer topic:
              const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

              // Helper to pad address to topic hex (right 20 bytes)
              const addrTopic = (a) => "0x" + a.toLowerCase().replace(/^0x/, "").padStart(64, "0");

              for (const lg of receipt.logs || []) {
                try {
                  if (!lg.address) continue;
                  if (lg.address.toLowerCase() !== tokenAddr) continue; // only token contract logs

                  if (!lg.topics || lg.topics.length === 0) continue;
                  if (lg.topics[0].toLowerCase() !== TRANSFER_TOPIC) continue;

                  // topics: [topic0, from, to]
                  const toTopic = lg.topics[2]?.toLowerCase?.() || null;
                  const valueHex = lg.data; // value in hex
                  // If adminAddr is available, ensure the 'to' matches admin
                  if (adminAddr && toTopic !== addrTopic(adminAddr)) {
                    // it's a transfer but to someone else; skip
                    continue;
                  }

                  // parse value
                  const valueBN = BigInt(valueHex);
                  // need decimals
                  const tokenDecimals = Number(process.env.USDT_DECIMALS || 18);
                  // compute human amount: valueBN / (10**decimals)
                  // We'll compare by normalizing both to smallest unit (integers)
                  const expectedUnits = BigInt(String(amt * (10 ** tokenDecimals)).split(".")[0]);
                  // But multiplication with floats can be unsafe; instead calculate as:
                  // expectedUnits = BigInt(Math.round(amt * 10**tokenDecimals)) ---- JS float issues, but acceptable for small decimals
                  // Simpler: convert amt string precisely
                  // We'll use parseUnits from ethers for exact conversion
                  let expectedUnitsBig;
                  try {
                    expectedUnitsBig = parseUnits(String(amt), tokenDecimals);
                    // parseUnits returns BigNumber (ethers) — convert to BigInt
                    expectedUnitsBig = BigInt(expectedUnitsBig.toString());
                  } catch (puErr) {
                    // fallback crude
                    expectedUnitsBig = BigInt(Math.round(amt * Math.pow(10, tokenDecimals)));
                  }

                  const logValueBig = BigInt(lg.data ?? "0x0");

                  if (logValueBig === expectedUnitsBig) {
                    // found exact matching transfer to admin
                    matchedTransfer = {
                      log: lg,
                      fromTopic: lg.topics[1],
                      toTopic: lg.topics[2],
                      value: logValueBig,
                    };
                    break;
                  } else {
                    // possible mismatch (maybe token uses different decimals)
                    // allow small tolerance? better to require exact match
                    continue;
                  }
                } catch (inner) {
                  // ignore parse issues, continue scanning logs
                  console.error("Error parsing receipt log:", inner);
                }
              } // end for logs

              if (matchedTransfer) {
                initialStatus = "on_chain_confirmed";
                noteSuffix = ` | tx confirmed & transfer found (block ${receipt.blockNumber})`;
              } else {
                // no matching transfer found, leave pending for manual check
                initialStatus = "pending";
                noteSuffix = ` | tx confirmed but no matching Transfer to custody found`;
              }
            } // tokenAddr present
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
    } // end if hash

  const now = new Date();

// base object without txHash
const depObj = {
  userId: user.userId,
  amount: amt,
  currency,
  method: method || (hash ? "manual_with_tx" : "manual"),
  status: initialStatus,
  note: (note || "") + noteSuffix,
  processedAt: initialStatus === "confirmed" ? now : null,
  createdAt: now,
  adminCreated: req.admin?.email || null,
  txMeta: txMeta || (receipt
    ? {
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed?.toString?.() ?? null,
        cumulativeGasUsed: receipt.cumulativeGasUsed?.toString?.() ?? null,
        status: receipt.status,
        logs: (receipt.logs || []).length,
      }
    : null),
  credited: false,
};

// 🔑 sirf tab txHash add karo jab real hash ho
if (hash) {
  depObj.txHash = hash;
}


    let created;
    try {
      created = await Deposit.create(depObj);
    } catch (e) {
  if (e && (e.code === 11000 || e.code === 11001) && hash) {
    const existing = await Deposit.findOne({ txHash: hash }).lean();
    return res.status(409).json({
      message: "Duplicate txHash (insert prevented)",
      deposit: existing,
    });
  }
  throw e;
}


    // If we found a matching on-chain transfer (or autoCredit explicitly set), auto-credit now
    const shouldAutoCredit = autoCredit || Boolean(matchedTransfer);

    if (shouldAutoCredit) {
      const session = await mongoose.startSession();
      session.startTransaction();
      try {
        const depCheck = await Deposit.findById(created._id).session(session);
        if (!depCheck) throw new Error("Deposit vanished after create (unexpected)");

        if (!depCheck.credited) {
          const amtNum = Number(depCheck.amount || 0);
            
          depCheck.status = "confirmed";
          depCheck.processedAt = new Date();
          depCheck.credited = true;
          depCheck.creditedAt = new Date();
          depCheck.adminConfirmedBy = req.admin?.email || "system:auto";
          depCheck.adminConfirmedAt = new Date();
          await depCheck.save({ session });
        }

        await session.commitTransaction();
        session.endSession();

        const fresh = await Deposit.findById(created._id).lean();
        return res.status(201).json({ message: "Deposit created and auto-credited.", deposit: fresh });
      } catch (creditErr) {
        await session.abortTransaction();
        session.endSession();
        console.error("Auto-credit failed:", creditErr);
        const dep = await Deposit.findById(created._id).lean();
        return res.status(201).json({
          message: "Deposit created but auto-credit failed. Admin review required.",
          deposit: dep,
          autoCreditError: String(creditErr.message || creditErr),
        });
      }
    }

    // default: return created deposit for manual admin review
    return res.status(201).json({
      message: created.status === "on_chain_confirmed"
        ? "Manual deposit created (on-chain confirmed). Awaiting admin approval/credit."
        : "Manual deposit created (pending). Awaiting admin approval.",
      deposit: created,
    });

  } catch (e) {
    console.error("admin/deposits manual create error:", e && e.stack ? e.stack : e);
    res.status(500).json({ message: "Manual deposit create failed", detail: String(e.message || e) });
  }
});




/* ------------------ GET /api/admin/deposits/summary (robust) ------------------ */
 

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

 