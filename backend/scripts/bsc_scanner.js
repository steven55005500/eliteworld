// bsc_scanner.js
// Usage: cd backend && node scripts/bsc_scanner.js
// Requires: ethers, mongoose (same versions as backend). Run from project root so requires('../models/...') works.

const { ethers } = require("ethers");
const mongoose = require("mongoose");
const path = require("path");

// Adjust these if your project layout is different
const PROJECT_ROOT = path.resolve(__dirname, ".."); // backend/
require("dotenv").config({ path: path.join(PROJECT_ROOT, "..", ".env") }); // tries project-root/.env

// Import project models & utils (adjust paths if needed)
const Pending = require("../models/Pending");
const User = require("../models/User");
const Deposit = require("../models/Deposit");
const { settleUserLots, makeNewLotForDeposit, lotView } = require("../utils/roiLots");
const { payReferralOnDeposit } = require("../utils/referralIncome");

// Config
const RPC = process.env.BSC_RPC_HTTP || "https://bsc-dataseed.binance.org";
const provider = new ethers.JsonRpcProvider(RPC);
const DEPOSIT_ADDR = (process.env.DEPOSIT_ADDRESS || "").toLowerCase();
const TOKEN_CONTRACT = process.env.TOKEN_CONTRACT || null;
const POLL_INTERVAL = Number(process.env.SCAN_POLL_INTERVAL_SEC || 12) * 1000;
const CONFIRMATIONS = Number(process.env.CONFIRMATIONS || 1);

// helper
const toBN = (n) => BigInt(n);

// Connect to MongoDB
async function connectMongo() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI not set. Exiting.");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI, { dbName: "eliteworld" });
  console.log("Mongo connected");
}

// derive token decimals/resolver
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
  }
}

// track last checked block
let lastCheckedBlock = 0n;

async function initLastBlock() {
  const bn = await provider.getBlockNumber();
  lastCheckedBlock = BigInt(bn) - BigInt(1 + CONFIRMATIONS); // start a little behind
  if (lastCheckedBlock < 0n) lastCheckedBlock = 0n;
  console.log("Starting scan at block", String(lastCheckedBlock));
}

// Utility: find matching pending (native)
// Improved: tolerates small rounding, accepts on-chain value >= expected, ensures pending created before block and not expired
async function findMatchingPendingNative(toAddress, valueWei, blockTimestamp) {
  const valueEth = Number(ethers.formatUnits(valueWei, 18)); // e.g., 0.1
  const tol = 1e-6;

  // Only consider pendings that are pending and not expired
  const candidates = await Pending.find({
    address: toAddress,
    status: "pending",
    expiresAt: { $gt: new Date() }
  }).sort({ createdAt: 1 });

  for (const p of candidates) {
    // ensure pending was created before this block (blockTimestamp is seconds)
    const createdAtSec = Math.floor(new Date(p.createdAt).getTime() / 1000);
    if (createdAtSec > Number(blockTimestamp)) continue;

    const amt = Number(p.amount || 0);

    // Accept if on-chain value >= expected (small tolerance), and not wildly different
    if ((valueEth + tol) >= amt && Math.abs(valueEth - amt) <= Math.max(1e-3, amt * 0.005)) {
      return p;
    }
  }
  return null;
}

// Utility: find matching pending for token (same improvements)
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

// Finalize deposit internally (mirrors /finalize route)
// Defensive: reload pending doc, ensure state, mark received atomically-ish, then proceed
async function finalizePending(pending, txHash) {
  try {
    // Reload the latest pending doc to avoid races
    const latest = await Pending.findById(pending._id);
    if (!latest) {
      console.warn("Pending disappeared:", pending._id);
      return;
    }
    if (latest.status !== "pending" && latest.status !== "received") {
      console.warn("Pending not in pending/received state, skipping:", latest.ref, latest.status);
      return;
    }

    // If not already set to received, set it
    if (latest.status === "pending") {
      latest.status = "received";
      latest.txHash = txHash;
      await latest.save();
    }

    // proceed using latest
    pending = latest;
    console.log("Finalizing pending:", pending.ref, "for user", pending.userId);

    const user = await User.findOne({ userId: pending.userId });
    if (!user) {
      console.warn("User not found for pending", pending._id);
      return;
    }
    const num = Number(pending.amount);
    const preTP = Number(user.tradePower || 0);
    const priorDeposits = await Deposit.countDocuments({ userId: user.userId });
    const preSettle = await settleUserLots(user);

    await Deposit.create({
      userId: user.userId,
      amount: Math.round((num || 0) * 1e4) / 1e4,
      network: pending.network || "BSC/BEP20",
      txHash,
    });

    await payReferralOnDeposit(user, num, { priorDeposits });

    user.tradePower = Math.round((preTP + num) * 1e4) / 1e4;
    makeNewLotForDeposit(user, num, { baseTP: preTP });

    await user.save();
    await Pending.deleteOne({ _id: pending._id });

    console.log("Finalize done for", pending.ref);
  } catch (e) {
    console.error("finalizePending error:", e);
  }
}

// Main scanning loop
async function scanLoop() {
  try {
    const latest = BigInt(await provider.getBlockNumber());
    const toCheckUntil = latest - BigInt(CONFIRMATIONS);
    if (toCheckUntil <= lastCheckedBlock) {
      // nothing new
      return;
    }

    // iterate blocks from lastCheckedBlock+1 to toCheckUntil
    for (let b = lastCheckedBlock + 1n; b <= toCheckUntil; b++) {
      const blockNum = Number(b);
      const block = await provider.getBlockWithTransactions(blockNum);
      if (!block) continue;
      console.log("Scanning block", blockNum, "txs:", block.transactions.length);

      // 1) native txs: check tx.to == DEPOSIT_ADDR
      for (const tx of block.transactions) {
        try {
          if (!tx.to) continue;
          if (tx.to.toLowerCase() === DEPOSIT_ADDR) {
            const valueWei = BigInt(tx.value || 0n);
            if (valueWei > 0n) {
              const pending = await findMatchingPendingNative(DEPOSIT_ADDR, valueWei, block.timestamp);
              if (pending) {
                console.log("Found matching native pending:", pending.ref, "tx:", tx.hash);
                // update pending and finalize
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

      // 2) token transfers (if TOKEN_CONTRACT configured) -- check logs in block
      if (TOKEN_CONTRACT) {
        try {
          const transferTopic = ethers.id("Transfer(address,address,uint256)");
          const logs = await provider.getLogs({
            address: TOKEN_CONTRACT,
            fromBlock: blockNum,
            toBlock: blockNum,
            topics: [transferTopic, null, ethers.hexZeroPad(DEPOSIT_ADDR, 32)]
          });
          for (const log of logs) {
            try {
              // log.data is hex encoded amount
              const raw = BigInt(log.data);
              const pending = await findMatchingPendingToken(DEPOSIT_ADDR, raw, block.timestamp);
              if (pending) {
                console.log("Found matching token pending:", pending.ref, "txLog:", log.transactionHash);
                pending.status = "received";
                pending.txHash = log.transactionHash;
                await pending.save();
                await finalizePending(pending, log.transactionHash);
              } else {
                console.log("Token transfer to deposit address but no pending matched:", String(ethers.formatUnits(raw, tokenDecimals)));
              }
            } catch (le) {
              console.warn("Error processing token log", le.message || le);
            }
          }
        } catch (e) {
          console.warn("Token log fetch error in block", blockNum, e.message || e);
        }
      }
    }

    lastCheckedBlock = toCheckUntil;
  } catch (e) {
    console.error("scanLoop error:", e);
  }
}

// Runner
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
  console.log("Scanner started. Poll interval (ms):", POLL_INTERVAL, "CONFIRMATIONS:", CONFIRMATIONS, "DEPOSIT_ADDR:", DEPOSIT_ADDR);
})();
