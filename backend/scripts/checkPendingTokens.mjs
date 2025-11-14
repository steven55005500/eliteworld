// scripts/checkPendingTokens.js
// Auto-loop version: runs every 20 seconds continuously

import mongoose from "mongoose";
import { ethers } from "ethers";
import PendingModel from "../models/Pending.js";

// --- CONFIG ---
const BSC_RPC = process.env.BSC_RPC || "https://bsc-dataseed.binance.org/";
const provider = new ethers.JsonRpcProvider(BSC_RPC);

// Accept both USDT and BUSD
const ACCEPTED_TOKENS = {
  USDT: "0x55d398326f99059fF775485246999027B3197955".toLowerCase(),
  BUSD: "0xe9e7cea3dedca5984780bafc599bd69add087d56".toLowerCase(),
};

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)"
];

const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");
const LOG_BLOCK_LOOKBACK = 20000;

async function findRecentTransferTx(tokenAddr, toAddress, minAmountRaw) {
  try {
    const current = await provider.getBlockNumber();
    const fromBlock = Math.max(1, current - LOG_BLOCK_LOOKBACK);

    const filter = {
      address: tokenAddr,
      fromBlock,
      toBlock: current,
      topics: [
        TRANSFER_TOPIC,
        null,
        ethers.hexZeroPad(ethers.getAddress(toAddress).toLowerCase(), 32)
      ],
    };

    const logs = await provider.getLogs(filter);
    if (!logs || logs.length === 0) return null;

    for (let i = logs.length - 1; i >= 0; i--) {
      const lg = logs[i];
      const amountRaw = ethers.AbiCoder.defaultAbiCoder().decode(["uint256"], lg.data)[0];
      if (BigInt(amountRaw) >= BigInt(minAmountRaw)) {
        return lg.transactionHash;
      }
    }
    return null;
  } catch (err) {
    console.error("findRecentTransferTx error:", err?.message || err);
    return null;
  }
}

async function scanOnce() {
  console.log("\n🔍 Checking pending deposits...");

  const pendings = await PendingModel.find({
    status: "pending",
    expiresAt: { $gt: new Date() },
  }).limit(200);

  if (!pendings.length) {
    console.log("No pending items.");
    return;
  }

  for (const p of pendings) {
    try {
      const addr = p.address;
      const expectedAmount = Number(p.amount);
      let found = false;

      for (const [tokenName, tokenAddr] of Object.entries(ACCEPTED_TOKENS)) {
        const token = new ethers.Contract(tokenAddr, ERC20_ABI, provider);

        const decimals = Number(await token.decimals().catch(() => 18));
        const balanceRaw = await token.balanceOf(addr).catch(() => null);
        if (!balanceRaw) continue;

        const balance = Number(balanceRaw) / 10 ** decimals;

        console.log(
          `Pending ${p.ref} @ ${addr} | Token=${tokenName} | Balance=${balance} | Need=${expectedAmount}`
        );

        if (balance + 1e-9 >= expectedAmount) {
          const minAmountRaw = BigInt(Math.floor(expectedAmount * 10 ** decimals)).toString();
          const tx = await findRecentTransferTx(tokenAddr, addr, minAmountRaw);

          p.status = "received";
          p.txHash = tx || p.txHash || null;
          p.token = tokenName;
          await p.save();

          console.log(
            `✅ Marked RECEIVED: ${p.ref} | Token=${tokenName} | Hash=${tx}`
          );

          found = true;
          break;
        }
      }

      if (!found) {
        console.log(`⏳ Not found yet for ${p.ref}`);
      }
    } catch (err) {
      console.error("Error scanning:", p.ref, err?.message || err);
    }
  }
}

// Main loop
async function start() {
  console.log("🚀 Deposit Scanner Started (USDT + BUSD)");

  await mongoose.connect(process.env.MONGO_URI, {});
  console.log("MongoDB Connected");

  // Run every 20 seconds
  setInterval(scanOnce, 20000);

  // Run immediately at start
  await scanOnce();
}

start().catch((err) => {
  console.error("Fatal Error:", err);
  process.exit(1);
});
