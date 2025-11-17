// backend/scripts/bsc_scanner.js
// Usage: cd repo-root && node scripts/bsc_scanner.js
const { ethers } = require("ethers");
const mongoose = require("mongoose");
const path = require("path");
const axios = require("axios"); // <-- added

// Project root and env
const PROJECT_ROOT = path.resolve(__dirname, ".."); // backend/
require("dotenv").config({ path: path.join(PROJECT_ROOT, "..", ".env") });

// Models & utils
const Pending = require("../models/Pending");
const User = require("../models/User");
const Deposit = require("../models/Deposit");
const { settleUserLots, makeNewLotForDeposit } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

// Config (env)
const RPC_LIST = (process.env.BSC_RPC_LIST || process.env.BSC_RPC || "").split(",").map(s=>s.trim()).filter(Boolean);
if (RPC_LIST.length === 0) RPC_LIST.push("https://bsc-dataseed.binance.org");

let rpcIdx = 0;
function nextRpcIdx() { rpcIdx = (rpcIdx + 1) % RPC_LIST.length; return rpcIdx; }
function currentRpc() { return RPC_LIST[rpcIdx % RPC_LIST.length]; }

function makeProvider(url) {
  // use HTTP provider; if you have ws url in list, ethers will accept it too
  return new ethers.JsonRpcProvider(url);
}

// scanner settings
const DEPOSIT_ADDR = (process.env.DEPOSIT_ADDRESS || "").toLowerCase();
const TOKEN_CONTRACT = (process.env.TOKEN_CONTRACT || "").toLowerCase() || null;
const POLL_INTERVAL = Number(process.env.SCAN_POLL_INTERVAL_SEC || 15) * 1000;
const CONFIRMATIONS = Number(process.env.CONFIRMATIONS || 1);

// throttle / retry settings
const MIN_GETLOGS_GAP_MS = Number(process.env.MIN_GETLOGS_GAP_MS || 40);
const MAX_LOG_BATCH = Number(process.env.MAX_LOG_BATCH || 8);

// helper sleep
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// resilient executor that rotates providers on failures
async function tryWithRotation(fn, opts = {}) {
  const tries = Math.max(1, Math.min(RPC_LIST.length, opts.maxTries || RPC_LIST.length));
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const rpcUrl = currentRpc();
    const provider = makeProvider(rpcUrl);
    try {
      return await fn(provider);
    } catch (err) {
      lastErr = err;
      console.warn(`Provider ${rpcUrl} failed: ${err?.message || err}. Rotating provider.`);
      nextRpcIdx();
      // small pause before next try
      await sleep(50 + Math.floor(Math.random() * 120));
    }
  }
  throw lastErr;
}

// getLogs with retries+backoff using current provider (but tryWithRotation wraps provider rotation)
async function getLogsWithRetries(provider, filter, maxRetries = 5) {
  const base = 200;
  const jitter = 150;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await provider.getLogs(filter);
    } catch (err) {
      const msg = String(err?.message || err);
      const isRateLimit = msg.includes("-32005") || /rate\s*limit/i.test(msg) || /getLogs.*rate/i.test(msg);
      if (!isRateLimit || attempt === maxRetries) throw err;
      const delay = Math.round(base * Math.pow(2, attempt) + (Math.random() * jitter));
      console.warn(`getLogs rate-limited (attempt ${attempt+1}/${maxRetries}), backing off ${delay}ms — ${msg}`);
      await sleep(delay);
    }
  }
  return [];
}

let _lastGetLogsTs = 0;
async function throttledGetLogs(provider, filter) {
  const now = Date.now();
  const since = now - _lastGetLogsTs;
  if (since < MIN_GETLOGS_GAP_MS) {
    await sleep(MIN_GETLOGS_GAP_MS - since + 1);
  }
  _lastGetLogsTs = Date.now();
  return getLogsWithRetries(provider, filter);
}

/* ---------- ETHERSCAN / BSCSCAN FALLBACK ---------- */
/**
 * Use BscScan (Etherscan V2 unified key also works) indexed API as fallback for logs.
 * Requires ETHERSCAN_API_KEY in .env (BscScan/Etherscan API key).
 * Uses api.bscscan.com endpoint which is the BSC explorer API.
 */
async function getLogsFromEtherscan(fromBlock, toBlock) {
  try {
    const apiKey = process.env.ETHERSCAN_API_KEY || process.env.BSCSCAN_APIKEY || process.env.BSCSCAN_API_KEY;
    if (!apiKey) {
      console.warn("ETHERSCAN_API_KEY not set; skipping etherscan/bscscan fallback.");
      return [];
    }

    const contract = TOKEN_CONTRACT;
    if (!contract) return [];

    const depositHex = DEPOSIT_ADDR.replace(/^0x/i, "").toLowerCase();
    const params = {
      module: "logs",
      action: "getLogs",
      address: contract,
      fromBlock: String(fromBlock),
      toBlock: String(toBlock),
      topic0: ethers.id("Transfer(address,address,uint256)"),
      topic2: "0x" + depositHex.padStart(64, "0"),
      apikey: apiKey
    };

    // BSC uses api.bscscan.com
    const res = await axios.get("https://api.bscscan.com/api", { params, timeout: 15000 });
    if (!res || !res.data) return [];
    // res.data.result expected to be array of logs when status=1
    // when no logs found, BscScan may return status: "0" and result: "No records found"
    if (Array.isArray(res.data.result)) return res.data.result;
    // fallback: if result is string or object, normalize to empty array
    return [];
  } catch (e) {
    console.warn("Etherscan/BscScan fallback failed:", e.message || e);
    return [];
  }
}

/* ---------------- fetchLogsForBlockOrRange (provider-first, then etherscan) ---------------- */
/**
 * Tries provider single-block -> provider small-range -> Etherscan single-block -> Etherscan range
 */
/* ---------------- fetchLogsForBlockOrRange (BscScan-first, then providers) ---------------- */
/**
 * Tries Etherscan/BscScan single-block -> Etherscan range -> provider single-block -> provider small-range
 * This reduces expensive provider.getLogs calls on noisy token contracts (like USDT).
 */
async function fetchLogsForBlockOrRange(blockNum) {
  if (!TOKEN_CONTRACT) return [];

  const transferTopic = ethers.id("Transfer(address,address,uint256)");
  const depositHex = DEPOSIT_ADDR.replace(/^0x/i, "").toLowerCase();
  const toTopic = "0x" + depositHex.padStart(64, "0");

  // 1) Etherscan/BscScan single-block (fast, indexed)
  try {
    const esSingle = await getLogsFromEtherscan(blockNum, blockNum);
    if (Array.isArray(esSingle) && esSingle.length) {
      console.log(`BscScan fallback returned ${esSingle.length} logs for block ${blockNum} (etherscan-first).`);
      return esSingle;
    }
  } catch (e) {
    console.warn("BscScan single-block fallback error (etherscan-first):", e?.message || e);
  }

  // 2) Etherscan/BscScan small-range fallback
  const fromB = Math.max(0, blockNum - MAX_LOG_BATCH + 1);
  try {
    const esRange = await getLogsFromEtherscan(fromB, blockNum);
    if (Array.isArray(esRange) && esRange.length) {
      console.log(`BscScan fallback returned ${esRange.length} logs for blocks ${fromB}-${blockNum} (etherscan-range).`);
      return esRange;
    }
  } catch (e2) {
    console.warn("BscScan range fallback error (etherscan-first):", e2?.message || e2);
  }

  // 3) Provider single-block (only if etherscan had no logs or failed)
  try {
    const singleFilter = { address: TOKEN_CONTRACT, fromBlock: blockNum, toBlock: blockNum, topics: [transferTopic, null, toTopic] };
    const logs = await tryWithRotation(async (provider) => {
      return await throttledGetLogs(provider, singleFilter);
    }, { maxTries: RPC_LIST.length });
    if (Array.isArray(logs) && logs.length) return logs;
  } catch (err) {
    console.warn(`single-block provider getLogs failed for ${blockNum}: ${err?.message || err}.`);
  }

  // 4) Provider small-range fallback
  try {
    const rangeFilter = { address: TOKEN_CONTRACT, fromBlock: fromB, toBlock: blockNum, topics: [transferTopic, null, toTopic] };
    const logs2 = await tryWithRotation(async (provider) => {
      return await getLogsWithRetries(provider, rangeFilter, 6);
    }, { maxTries: RPC_LIST.length });
    if (Array.isArray(logs2) && logs2.length) return logs2;
  } catch (err2) {
    console.warn(`provider range fallback failed for blocks ${fromB}-${blockNum}: ${err2?.message || err2}`);
  }

  // nothing found
  return [];
}


/* ---------------- Mongo connect + token init + lastBlock ---------------- */
async function connectMongo() {
  if (!process.env.MONGO_URI) { console.error("MONGO_URI not set. Exiting."); process.exit(1); }
  await mongoose.connect(process.env.MONGO_URI, { dbName: "eliteworld" });
  console.log("Mongo connected");
}

let tokenDecimals = 18;
async function initToken() {
  if (!TOKEN_CONTRACT) {
    console.log("No TOKEN_CONTRACT configured — scanner will detect native BNB only.");
    return;
  }
  try {
    // use rotation to call decimals (provider chosen by tryWithRotation)
    const decimals = await tryWithRotation(async (provider) => {
      const contract = new ethers.Contract(TOKEN_CONTRACT, ["function decimals() view returns (uint8)"], provider);
      return contract.decimals();
    });
    tokenDecimals = Number(decimals);
    console.log("Token decimals:", tokenDecimals);
  } catch (e) {
    console.warn("Token init failed:", e?.message || e);
    tokenDecimals = 18;
  }
}

let lastCheckedBlock = 0n;
async function initLastBlock() {
  // use rotation for blockNumber
  const bn = await tryWithRotation(p => p.getBlockNumber());
  lastCheckedBlock = BigInt(bn) - BigInt(1 + CONFIRMATIONS);
  if (lastCheckedBlock < 0n) lastCheckedBlock = 0n;
  console.log("Starting scan at block", String(lastCheckedBlock));
}

/* ---------------- matching helpers — unchanged ---------------- */
async function findMatchingPendingNative(toAddress, valueWei, blockTimestamp) {
  const valueEth = Number(ethers.formatUnits(valueWei, 18));
  const tol = 1e-6;
  const candidates = await Pending.find({ address: toAddress, status: "pending", expiresAt: { $gt: new Date() } }).sort({ createdAt: 1 });
  for (const p of candidates) {
    const createdAtSec = Math.floor(new Date(p.createdAt).getTime() / 1000);
    if (createdAtSec > Number(blockTimestamp)) continue;
    const amt = Number(p.amount || 0);
    if ((valueEth + tol) >= amt && Math.abs(valueEth - amt) <= Math.max(1e-3, amt * 0.005)) return p;
  }
  return null;
}

async function findMatchingPendingToken(toAddress, rawValue, blockTimestamp) {
  const valueToken = Number(ethers.formatUnits(rawValue, tokenDecimals));
  const tol = 1e-6;
  const candidates = await Pending.find({ address: toAddress, status: "pending", expiresAt: { $gt: new Date() } }).sort({ createdAt: 1 });
  for (const p of candidates) {
    const createdAtSec = Math.floor(new Date(p.createdAt).getTime() / 1000);
    if (createdAtSec > Number(blockTimestamp)) continue;
    const amt = Number(p.amount || 0);
    if ((valueToken + tol) >= amt && Math.abs(valueToken - amt) <= Math.max(1e-3, amt * 0.005)) return p;
  }
  return null;
}

/* ---------------- finalizePending (unchanged) ---------------- */
async function finalizePending(pending, txHash) {
  try {
    const latest = await Pending.findById(pending._id);
    if (!latest) { console.warn("Pending disappeared:", pending._id); return; }
    if (latest.status !== "pending" && latest.status !== "received") { console.warn("Pending not in pending/received state, skipping:", latest.ref, latest.status); return; }
    if (latest.status === "pending") { latest.status = "received"; latest.txHash = txHash; await latest.save(); }

    const p = latest;
    console.log("Finalizing pending:", p.ref, "for user", p.userId);
    const user = await User.findOne({ userId: p.userId });
    if (!user) { console.warn("User not found for pending", p._id); return; }

    const num = Number(p.amount);
    const preTP = Number(user.tradePower || 0);
    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });
    const preSettle = await settleUserLots(user);

    // create deposit with on-chain / credited metadata so admin UI won't show it as manual/pending
    const created = await Deposit.create({
      userId: user.userId,
      ref: p.ref,
      amount: Math.round((num || 0) * 1e4) / 1e4,
      network: p.network || "BSC/BEP20",
      method: p.method || "onchain",
      txHash: txHash || p.txHash || null,
      status: "confirmed",
      credited: true,
      creditedAt: new Date(),
      processedAt: new Date(),
      adminConfirmedBy: "scanner",
      adminConfirmedAt: new Date(),
    });

    // increment user's app balance (totalEarned) and run referral + lots + tradePower
    user.totalEarned = Number((user.totalEarned || 0)) + Number(num || 0);
    await payReferralOnDeposit(user, num, { priorDeposits }).catch(e => {
      console.error("payReferralOnDeposit failed (scanner):", e);
    });
    // update tradePower and create lot
    user.tradePower = Math.round((preTP + num) * 1e4) / 1e4;
    makeNewLotForDeposit(user, num, { baseTP: preTP });
    await user.save();

    // remove pending after successful finalize
    await Pending.deleteOne({ _id: p._id });
    console.log("Finalize done for", p.ref, "depositId:", created._id);

  } catch (e) {
    console.error("finalizePending error:", e);
  }
}

/* ---------------- main scan loop ---------------- */
async function scanLoop() {
  try {
    const latest = BigInt(await tryWithRotation(p => p.getBlockNumber()));
    const toCheckUntil = latest - BigInt(CONFIRMATIONS);
    if (toCheckUntil <= lastCheckedBlock) return;

    for (let b = lastCheckedBlock + 1n; b <= toCheckUntil; b++) {
      const blockNum = Number(b);

      // try full tx block (via rotation)
      let block = null;
      try {
        const hex = "0x" + blockNum.toString(16);
        block = await tryWithRotation(p => p.send("eth_getBlockByNumber", [hex, true]));
      } catch (err) {
        console.warn("eth_getBlockByNumber failed for", blockNum, err?.message || err);
        try {
          const bobj = await tryWithRotation(p => p.getBlock(blockNum));
          if (bobj && Array.isArray(bobj.transactions)) {
            block = { number: bobj.number, timestamp: bobj.timestamp, transactions: [] };
          } else block = null;
        } catch (e2) {
          console.warn("Fallback getBlock failed for", blockNum, e2?.message || e2);
          block = null;
        }
      }

      if (!block) continue;
      console.log("Scanning block", blockNum, "txs:", (block.transactions || []).length);

      // native handling (only when TOKEN_CONTRACT not configured)
      if (!TOKEN_CONTRACT) {
        for (const tx of (block.transactions || [])) {
          try {
            if (!tx.to) continue;
            if (tx.to.toLowerCase() === DEPOSIT_ADDR) {
              let rawValue = tx.value ?? tx?.amount ?? "0x0";
              let valueWei = 0n;
              if (typeof rawValue === "string" && rawValue.startsWith("0x")) valueWei = BigInt(rawValue);
              else valueWei = BigInt(String(rawValue));
              if (valueWei > 0n) {
                const pending = await findMatchingPendingNative(DEPOSIT_ADDR, valueWei, block.timestamp);
                if (pending) {
                  console.log("Found matching native pending:", pending.ref, "tx:", tx.hash);
                  pending.status = "received"; pending.txHash = tx.hash; await pending.save();
                  await finalizePending(pending, tx.hash);
                } else console.log("Native tx to deposit address but no pending matched (value)", String(ethers.formatUnits(valueWei, 18)));
              }
            }
          } catch (innerErr) { console.warn("Error processing tx in block", blockNum, innerErr.message || innerErr); }
        }
      }

      // token logs: if TOKEN_CONTRACT configured
      if (TOKEN_CONTRACT) {
        try {
          const logs = await fetchLogsForBlockOrRange(blockNum);
          for (const log of logs) {
            try {
              const raw = BigInt(log.data || "0x0");
              const pending = await findMatchingPendingToken(DEPOSIT_ADDR, raw, block.timestamp);
              if (pending) {
                console.log("Found matching token pending:", pending.ref, "txLog:", log.transactionHash);
                pending.status = "received"; pending.txHash = log.transactionHash; await pending.save();
                await finalizePending(pending, log.transactionHash);
              } else {
                console.log("Token transfer to deposit address but no pending matched:", String(ethers.formatUnits(raw, tokenDecimals)), "tx:", log.transactionHash);
              }
            } catch (le) { console.warn("Error processing token log", le.message || le); }
          }
        } catch (e) { console.warn("Token log fetch overall error in block", blockNum, e.message || e); }
      }
    }

    lastCheckedBlock = toCheckUntil;
  } catch (e) {
    console.error("scanLoop error:", e);
  }
}

/* ---------------- Runner ---------------- */
(async () => {
  console.log("Starting BSC scanner...");
  if (!DEPOSIT_ADDR) { console.error("DEPOSIT_ADDRESS not configured. Set DEPOSIT_ADDRESS in .env and restart scanner."); process.exit(1); }
  console.log("Using RPC endpoints:", RPC_LIST);
  await connectMongo();
  await initToken();
  await initLastBlock();
  setInterval(scanLoop, POLL_INTERVAL);
  console.log("Scanner started. Poll interval (ms):", POLL_INTERVAL, "CONFIRMATIONS:", CONFIRMATIONS, "DEPOSIT_ADDR:", DEPOSIT_ADDR, "TOKEN_CONTRACT:", TOKEN_CONTRACT || "none");
})();
