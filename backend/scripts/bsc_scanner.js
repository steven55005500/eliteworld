// backend/scripts/bsc_scanner.js
// Usage: cd repo-root && node scripts/bsc_scanner.js
const { ethers } = require("ethers");
const mongoose = require("mongoose");
const path = require("path");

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
let RPC_LIST = (process.env.BSC_RPC_LIST || process.env.BSC_RPC || "").split(",").map(s=>s.trim()).filter(Boolean);
if (RPC_LIST.length === 0) RPC_LIST.push("https://bsc-dataseed.binance.org");

// scanner settings (tunable via env)
let rpcIdx = 0;

// defaults - read from env, but safer defaults
const POLL_INTERVAL = Number(process.env.SCAN_POLL_INTERVAL_SEC || 30) * 1000; // default 30s
const CONFIRMATIONS = Number(process.env.CONFIRMATIONS || 1);
const MIN_GETLOGS_GAP_MS = Number(process.env.MIN_GETLOGS_GAP_MS || 200); // ms
const MAX_LOG_BATCH = Number(process.env.MAX_LOG_BATCH || 4);
const PROVIDER_COOLDOWN_MS = Number(process.env.PROVIDER_COOLDOWN_MS || 60_000); // 60s

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------------- provider helpers + cooldowns ---------------- */
// map url -> cooldownUntilTimestamp
const providerCooldowns = new Map();

function removeRpc(url) {
  const i = RPC_LIST.findIndex(u => u === url);
  if (i !== -1) RPC_LIST.splice(i, 1);
  if (rpcIdx >= RPC_LIST.length) rpcIdx = 0;
}

// create provider and attach the url for later identification
function makeProvider(url) {
  const p = new ethers.JsonRpcProvider(url);
  // attach for easier identification in logs
  p._rpcUrl = url;
  return p;
}

// find next healthy rpc index (skips cooled providers)
function getNextHealthyRpcIdx(startIdx = rpcIdx) {
  if (!RPC_LIST.length) return -1;
  const n = RPC_LIST.length;
  for (let i = 0; i < n; i++) {
    const idx = (startIdx + i) % n;
    const url = RPC_LIST[idx];
    const cooldownUntil = providerCooldowns.get(url) || 0;
    if (Date.now() >= cooldownUntil) return idx;
  }
  return -1;
}

function currentRpc() {
  const idx = getNextHealthyRpcIdx(rpcIdx);
  if (idx === -1) return null;
  rpcIdx = idx;
  return RPC_LIST[rpcIdx];
}

function nextRpcIdx() {
  const nextStart = (rpcIdx + 1) % Math.max(1, RPC_LIST.length);
  const idx = getNextHealthyRpcIdx(nextStart);
  if (idx === -1) return rpcIdx; // no change
  rpcIdx = idx;
  return rpcIdx;
}

/* ---------- probe and prune at startup to remove unauthorized endpoints ---------- */
async function probeAndPruneRpcs() {
  if (!RPC_LIST.length) return;
  console.log("Probing RPC endpoints for authorization...");
  for (let i = 0; i < RPC_LIST.length; ) {
    const url = RPC_LIST[i];
    const provider = makeProvider(url);
    try {
      // quick probe with timeout
      await Promise.race([
        provider.getNetwork(),
        new Promise((_, rej) => setTimeout(() => rej(new Error("probe-timeout")), 2500))
      ]);
      console.log("RPC ok:", url);
      i++;
    } catch (err) {
      const m = String(err?.message || err).toLowerCase();
      if (m.includes("unauthorized") || m.includes("authentication")) {
        console.warn("Probe: unauthorized RPC removed:", url);
        RPC_LIST.splice(i, 1); // remove and don't increment index
      } else {
        console.warn("Probe: rpc probe failed (kept):", url, m);
        i++;
      }
    }
  }
  if (RPC_LIST.length === 0) {
    console.error("All configured RPC endpoints are invalid/unauthorized. Please update RPC_LIST with valid endpoints (include API keys where required). Exiting.");
    process.exit(1);
  }
  console.log("RPCs after probe:", RPC_LIST);
}

/* ---------------- resilient executor that rotates providers on failures ---------------- */
async function tryWithRotation(fn, opts = {}) {
  const tries = Math.max(1, Math.min(Math.max(1, RPC_LIST.length), opts.maxTries || RPC_LIST.length));
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const rpcUrl = currentRpc();
    if (!rpcUrl) throw new Error("No RPC endpoints available");
    const provider = makeProvider(rpcUrl);
    try {
      return await fn(provider);
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err).toLowerCase();
      if (msg.includes("unauthorized") || msg.includes("authentication")) {
        console.warn(`Provider ${rpcUrl} unauthorized. Removing from list.`);
        removeRpc(rpcUrl);
        if (RPC_LIST.length === 0) throw new Error("All RPC endpoints unauthorized/removed. Fix config.");
      } else {
        console.warn(`Provider ${rpcUrl} failed: ${msg}. Rotating provider.`);
        // if provider signals rate-limit-like errors, set a cooldown for it
        const isRate = /rate|limit|limit exceeded|-32005/.test(msg);
        if (isRate) {
          providerCooldowns.set(rpcUrl, Date.now() + PROVIDER_COOLDOWN_MS);
          console.warn(`Cooldown set for ${rpcUrl} for ${PROVIDER_COOLDOWN_MS}ms`);
        }
        nextRpcIdx();
      }
      // wait a bit before trying next provider
      await sleep(100 + Math.floor(Math.random() * 250));
    }
  }
  throw lastErr;
}

/* ---------------- getLogs with retries+backoff (marks provider cooldown on repeated rate-limits) ---------------- */
async function getLogsWithRetries(provider, filter, maxRetries = 6) {
  const base = 300;
  const jitter = 250;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await provider.getLogs(filter);
    } catch (err) {
      const msg = String(err?.message || err).toLowerCase();
      // if unauthorized => bubble up special error
      if (msg.includes("unauthorized") || msg.includes("authentication")) {
        const e = new Error("UNAUTHORIZED_RPC");
        e.code = "UNAUTHORIZED_RPC";
        throw e;
      }
      const isRateLimit = msg.includes("-32005") || /rate\s*limit/i.test(msg) || /method eth_getLogs in batch triggered rate limit/i.test(msg) || /limit exceeded/i.test(msg);
      if (!isRateLimit || attempt === maxRetries) throw err;

      // mark provider cooldown if it has failed multiple attempts
      try {
        const url = provider._rpcUrl || null;
        if (url && attempt >= 1) {
          providerCooldowns.set(url, Date.now() + PROVIDER_COOLDOWN_MS);
          console.warn(`Marking provider ${url} as cooldown for ${PROVIDER_COOLDOWN_MS}ms due to repeated rate-limits`);
        }
      } catch (e) { /* ignore */ }

      const delay = Math.round(base * Math.pow(2, attempt) + (Math.random() * jitter));
      console.warn(`getLogs rate-limited (attempt ${attempt+1}/${maxRetries+1}), backing off ${delay}ms — ${msg}`);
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

/* ---------------- fetch logs for a block with fallback ---------------- */
async function fetchLogsForBlockOrRange(blockNum) {
  const transferTopic = ethers.id("Transfer(address,address,uint256)");
  const depositHex = (DEPOSIT_ADDR || "").replace(/^0x/i, "").toLowerCase();
  const toTopic = "0x" + depositHex.padStart(64, "0");

  const singleFilter = { address: TOKEN_CONTRACT, fromBlock: blockNum, toBlock: blockNum, topics: [transferTopic, null, toTopic] };

  try {
    return await tryWithRotation(async (provider) => {
      return await throttledGetLogs(provider, singleFilter);
    }, { maxTries: RPC_LIST.length });
  } catch (err) {
    console.warn(`single-block getLogs failed for ${blockNum}: ${err?.message || err}. Trying small range fallback.`);
    const fromB = Math.max(0, blockNum - Math.max(1, MAX_LOG_BATCH) + 1);
    const rangeFilter = { address: TOKEN_CONTRACT, fromBlock: fromB, toBlock: blockNum, topics: [transferTopic, null, toTopic] };
    try {
      return await tryWithRotation(async (provider) => {
        return await getLogsWithRetries(provider, rangeFilter, 6);
      }, { maxTries: RPC_LIST.length });
    } catch (err2) {
      console.warn(`range fallback also failed for blocks ${fromB}-${blockNum}: ${err2?.message || err2}`);
      return [];
    }
  }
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

    await Deposit.create({ userId: user.userId, amount: Math.round((num || 0) * 1e4) / 1e4, network: p.network || "BSC/BEP20", txHash });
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

/* ---------------- main scan loop ---------------- */
async function scanLoop() {
  try {
    if (!RPC_LIST.length) {
      console.error("No RPC endpoints available at runtime. Exiting.");
      process.exit(1);
    }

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
            block = { number: bobj.number, timestamp: bobj.timestamp, transactions: bobj.transactions };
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
  await probeAndPruneRpcs();
  await connectMongo();
  await initToken();
  await initLastBlock();
  setInterval(scanLoop, POLL_INTERVAL);
  console.log("Scanner started. Poll interval (ms):", POLL_INTERVAL, "CONFIRMATIONS:", CONFIRMATIONS, "DEPOSIT_ADDR:", DEPOSIT_ADDR, "TOKEN_CONTRACT:", TOKEN_CONTRACT || "none");
})();
