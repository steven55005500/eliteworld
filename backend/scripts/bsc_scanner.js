// backend/scripts/bsc_scanner.js
// Usage: run from repo root (Railway runs from /app): node scripts/bsc_scanner.js
// Requires: ethers, mongoose. Assumes models are at ../models/* relative to this file.

const { ethers } = require("ethers");
const mongoose = require("mongoose");
const path = require("path");

// Project root and env
const PROJECT_ROOT = path.resolve(__dirname, ".."); // backend/
require("dotenv").config({ path: path.join(PROJECT_ROOT, "..", ".env") });

// Import models & utils
const Pending = require("../models/Pending");
const User = require("../models/User");
const Deposit = require("../models/Deposit");
const { settleUserLots, makeNewLotForDeposit } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

// Config
const RPC = process.env.BSC_RPC_HTTP || process.env.BSC_RPC || "https://bsc-dataseed.binance.org";
const provider = new ethers.JsonRpcProvider(RPC);
const DEPOSIT_ADDR = (process.env.DEPOSIT_ADDRESS || "").toLowerCase();
const TOKEN_CONTRACT = (process.env.TOKEN_CONTRACT || "").toLowerCase() || null;
const POLL_INTERVAL = Number(process.env.SCAN_POLL_INTERVAL_SEC || 12) * 1000;
const CONFIRMATIONS = Number(process.env.CONFIRMATIONS || 1);

// Throttle / retry config (adjust via env)
const MIN_GETLOGS_GAP_MS = Number(process.env.MIN_GETLOGS_GAP_MS || 30); // ms gap between getLogs calls
const MAX_LOG_BATCH = Number(process.env.MAX_LOG_BATCH || 10); // fallback range size when single-block getLogs fails

/* -------------------- Helpers: sleep + resilient getLogs -------------------- */
function sleep(ms) {
  return new Promise((res) => setTimeout(res, ms));
}

async function getLogsWithRetries(filter, opts = {}) {
  const maxRetries = opts.maxRetries ?? 5;
  const baseDelay = opts.baseDelayMs ?? 250;
  const jitter = opts.jitter ?? 150;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await provider.getLogs(filter);
    } catch (err) {
      const msg = String(err?.message || err);
      const isRateLimit = msg.includes("-32005") || /rate\s*limit/i.test(msg) || /eth_getLogs.*rate/i.test(msg);
      if (!isRateLimit || attempt === maxRetries) {
        // not a rate-limit or no retries left -> rethrow
        throw err;
      }
      const delay = Math.round(baseDelay * Math.pow(2, attempt) + (Math.random() * jitter));
      console.warn(`getLogs rate-limited (attempt ${attempt + 1}/${maxRetries}), backing off ${delay}ms — reason: ${msg}`);
      await sleep(delay);
    }
  }
  return [];
}

let _lastGetLogsTs = 0;
async function throttledGetLogs(filter) {
  const now = Date.now();
  const since = now - _lastGetLogsTs;
  if (since < MIN_GETLOGS_GAP_MS) {
    await sleep(MIN_GETLOGS_GAP_MS - since + 1);
  }
  _lastGetLogsTs = Date.now();
  return getLogsWithRetries(filter);
}

// Try single-block logs; on failure try a small range up to MAX_LOG_BATCH
async function fetchLogsForBlockOrRange(blockNum) {
  const transferTopic = ethers.id("Transfer(address,address,uint256)");
  const depositHex = DEPOSIT_ADDR.replace(/^0x/i, "").toLowerCase();
  const toTopic = "0x" + depositHex.padStart(64, "0");

  const singleFilter = { address: TOKEN_CONTRACT, fromBlock: blockNum, toBlock: blockNum, topics: [transferTopic, null, toTopic] };
  try {
    return await throttledGetLogs(singleFilter);
  } catch (err) {
    console.warn(`single-block getLogs failed for ${blockNum}: ${err?.message || err}. Trying small range fallback.`);
    const fromB = Math.max(0, blockNum - MAX_LOG_BATCH + 1);
    const rangeFilter = { address: TOKEN_CONTRACT, fromBlock: fromB, toBlock: blockNum, topics: [transferTopic, null, toTopic] };
    try {
      const logsRange = await getLogsWithRetries(rangeFilter, { maxRetries: 6, baseDelayMs: 300, jitter: 300 });
      // filter results to blockNum where possible (some providers return blockNumber as hex/number)
      return logsRange.filter(l => {
        if (!l.blockNumber) return true;
        const bn = Number(l.blockNumber);
        return bn === blockNum;
      });
    } catch (err2) {
      console.warn(`range fallback also failed for blocks ${fromB}-${blockNum}: ${err2?.message || err2}`);
      return [];
    }
  }
}

/* -------------------- Connect to MongoDB -------------------- */
async function connectMongo() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI not set. Exiting.");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI, { dbName: "eliteworld" });
  console.log("Mongo connected");
}

/* -------------------- Token init -------------------- */
let tokenDecimals = 18;
let tokenIface = null;
async function initToken() {
  if (!TOKEN_CONTRACT) {
    console.log("No TOKEN_CONTRACT configured — only native BNB will be matched.");
    return;
  }
  try {
    tokenIface = new ethers.Contract(TOKEN_CONTRACT, [
      "function decimals() view returns (uint8)",
      "event Transfer(address indexed from, address indexed to, uint256 value)"
    ], provider);
    const d = await tokenIface.decimals();
    tokenDecimals = Number(d);
    console.log("Token decimals:", tokenDecimals);
  } catch (e) {
    console.warn("Token init failed:", e.message || e);
    tokenIface = null;
    tokenDecimals = 18;
  }
}

/* -------------------- Track last checked block -------------------- */
let lastCheckedBlock = 0n;
async function initLastBlock() {
  const bn = await provider.getBlockNumber();
  lastCheckedBlock = BigInt(bn) - BigInt(1 + CONFIRMATIONS);
  if (lastCheckedBlock < 0n) lastCheckedBlock = 0n;
  console.log("Starting scan at block", String(lastCheckedBlock));
}

/* -------------------- Matching helpers (native & token) -------------------- */
async function findMatchingPendingNative(toAddress, valueWei, blockTimestamp) {
  const valueEth = Number(ethers.formatUnits(valueWei, 18));
  const tol = 1e-6;

  const candidates = await Pending.find({
    address: toAddress,
    status: "pending",
    expiresAt: { $gt: new Date() }
  }).sort({ createdAt: 1 });

  for (const p of candidates) {
    const createdAtSec = Math.floor(new Date(p.createdAt).getTime() / 1000);
    if (createdAtSec > Number(blockTimestamp)) continue;
    const amt = Number(p.amount || 0);
    if ((valueEth + tol) >= amt && Math.abs(valueEth - amt) <= Math.max(1e-3, amt * 0.005)) {
      return p;
    }
  }
  return null;
}

async function findMatchingPendingToken(toAddress, rawValue, blockTimestamp) {
  const valueToken = Number(ethers.formatUnits(rawValue, tokenDecimals));
  const tol = 1e-6;

  const candidates = await Pending.find({
    address: toAddress,
    status: "pending",
    expiresAt: { $gt: new Date() }
  }).sort({ createdAt: 1 });

  for (const p of candidates) {
    const createdAtSec = Math.floor(new Date(p.createdAt).getTime() / 1000);
    if (createdAtSec > Number(blockTimestamp)) continue;
    const amt = Number(p.amount || 0);
    if ((valueToken + tol) >= amt && Math.abs(valueToken - amt) <= Math.max(1e-3, amt * 0.005)) {
      return p;
    }
  }
  return null;
}

/* -------------------- Finalize pending (defensive) -------------------- */
async function finalizePending(pending, txHash) {
  try {
    const latest = await Pending.findById(pending._id);
    if (!latest) {
      console.warn("Pending disappeared:", pending._id);
      return;
    }
    if (latest.status !== "pending" && latest.status !== "received") {
      console.warn("Pending not in pending/received state, skipping:", latest.ref, latest.status);
      return;
    }

    if (latest.status === "pending") {
      latest.status = "received";
      latest.txHash = txHash;
      await latest.save();
    }

    const p = latest;
    console.log("Finalizing pending:", p.ref, "for user", p.userId);

    const user = await User.findOne({ userId: p.userId });
    if (!user) {
      console.warn("User not found for pending", p._id);
      return;
    }

    const num = Number(p.amount);
    const preTP = Number(user.tradePower || 0);
    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });
    const preSettle = await settleUserLots(user);

    await Deposit.create({
      userId: user.userId,
      amount: Math.round((num || 0) * 1e4) / 1e4,
      network: p.network || "BSC/BEP20",
      txHash,
    });

    await payReferralOnDeposit(user, num, { priorDeposits });

    user.tradePower = Math.round((preTP + num) * 1e4) / 1e4;
    makeNewLotForDeposit(user, num, { baseTP: preTP });

    await user.save();
    await Pending.deleteOne({ _id: p._id });

    console.log("Finalize done for", p.ref);
  } catch (e) {
    console.error("finalizePending error:", e);
  }
}

/* -------------------- Main scan loop -------------------- */
async function scanLoop() {
  try {
    const latest = BigInt(await provider.getBlockNumber());
    const toCheckUntil = latest - BigInt(CONFIRMATIONS);
    if (toCheckUntil <= lastCheckedBlock) return;

    for (let b = lastCheckedBlock + 1n; b <= toCheckUntil; b++) {
      const blockNum = Number(b);

      // Try RPC method to get block with full transactions
      let block = null;
      try {
        const hex = "0x" + blockNum.toString(16);
        block = await provider.send("eth_getBlockByNumber", [hex, true]); // full txs
      } catch (err) {
        console.warn("eth_getBlockByNumber failed for", blockNum, err?.message || err);
        try {
          const bobj = await provider.getBlock(blockNum);
          if (bobj && Array.isArray(bobj.transactions)) {
            // provider returned tx hashes only: set empty tx list (we rely on logs for token scanning)
            block = { number: bobj.number, timestamp: bobj.timestamp, transactions: [] };
          } else {
            block = null;
          }
        } catch (e2) {
          console.warn("Fallback getBlock failed for", blockNum, e2?.message || e2);
          block = null;
        }
      }

      if (!block) continue;

      console.log("Scanning block", blockNum, "txs:", (block.transactions || []).length);

      // 1) native txs: process only when TOKEN_CONTRACT is NOT set
      if (!TOKEN_CONTRACT) {
        for (const tx of (block.transactions || [])) {
          try {
            if (!tx.to) continue;
            if (tx.to.toLowerCase() === DEPOSIT_ADDR) {
              let rawValue = tx.value ?? tx?.amount ?? "0x0";
              let valueWei = 0n;
              if (typeof rawValue === "string" && rawValue.startsWith("0x")) {
                valueWei = BigInt(rawValue);
              } else {
                valueWei = BigInt(String(rawValue));
              }

              if (valueWei > 0n) {
                const pending = await findMatchingPendingNative(DEPOSIT_ADDR, valueWei, block.timestamp);
                if (pending) {
                  console.log("Found matching native pending:", pending.ref, "tx:", tx.hash);
                  pending.status = "received";
                  pending.txHash = tx.hash;
                  await pending.save();
                  await finalizePending(pending, tx.hash);
                } else {
                  console.log("Native tx to deposit address but no pending matched (value)", String(ethers.formatUnits(valueWei, 18)));
                }
              }
            }
          } catch (innerErr) {
            console.warn("Error processing tx in block", blockNum, innerErr.message || innerErr);
          }
        }
      }

      // 2) token Transfer logs (independent of eth_getBlockByNumber) — runs only if TOKEN_CONTRACT configured
      if (TOKEN_CONTRACT) {
        try {
          const logs = await fetchLogsForBlockOrRange(blockNum);

          for (const log of logs) {
            try {
              const raw = BigInt(log.data || "0x0");
              const pending = await findMatchingPendingToken(DEPOSIT_ADDR, raw, block.timestamp);
              if (pending) {
                console.log("Found matching token pending:", pending.ref, "txLog:", log.transactionHash);
                pending.status = "received";
                pending.txHash = log.transactionHash;
                await pending.save();
                await finalizePending(pending, log.transactionHash);
              } else {
                console.log("Token transfer to deposit address but no pending matched:", String(ethers.formatUnits(raw, tokenDecimals)), "tx:", log.transactionHash);
              }
            } catch (le) {
              console.warn("Error processing token log", le.message || le);
            }
          }
        } catch (e) {
          console.warn("Token log fetch overall error in block", blockNum, e.message || e);
        }
      }
    }

    lastCheckedBlock = toCheckUntil;
  } catch (e) {
    console.error("scanLoop error:", e);
  }
}

/* -------------------- Runner -------------------- */
(async () => {
  console.log("Starting BSC scanner...");
  if (!DEPOSIT_ADDR) {
    console.error("DEPOSIT_ADDRESS not configured. Set DEPOSIT_ADDRESS in .env and restart scanner.");
    process.exit(1);
  }
  await connectMongo();
  await initToken();
  await initLastBlock();

  // run loop periodically
  setInterval(scanLoop, POLL_INTERVAL);
  console.log("Scanner started. Poll interval (ms):", POLL_INTERVAL, "CONFIRMATIONS:", CONFIRMATIONS, "DEPOSIT_ADDR:", DEPOSIT_ADDR, "TOKEN_CONTRACT:", TOKEN_CONTRACT || "none");
})();
