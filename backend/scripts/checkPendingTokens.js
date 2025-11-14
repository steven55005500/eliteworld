// scripts/checkPendingTokens.js
// Usage: NODE_ENV=production node scripts/checkPendingTokens.js
// Requires: ethers v6, mongoose, environment variables: MONGO_URI, BSC_RPC

import mongoose from "mongoose";
import { ethers } from "ethers";
import PendingModel from "../models/Pending.js"; // adjust path if needed

// --- CONFIG ---
const BSC_RPC = process.env.BSC_RPC || "https://bsc-dataseed.binance.org/";
const provider = new ethers.JsonRpcProvider(BSC_RPC);

// Accept both USDT and BUSD (BEP-20)
const ACCEPTED_TOKENS = {
  USDT: "0x55d398326f99059fF775485246999027B3197955".toLowerCase(), // Tether USDT (BSC)
  BUSD: "0xe9e7cea3dedca5984780bafc599bd69add087d56".toLowerCase(), // BUSD (BSC)
};

// Minimal ERC20 ABI
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)"
];

// Topic for ERC20 Transfer event
const TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");

// how many blocks back to search for token transfer logs
const LOG_BLOCK_LOOKBACK = 20_000; // ~ a few hours; adjust as needed

async function findRecentTransferTx(tokenAddr, toAddress, minAmountRaw) {
  // returns transactionHash if found, else null
  try {
    const current = await provider.getBlockNumber();
    const fromBlock = Math.max(1, current - LOG_BLOCK_LOOKBACK);
    const topics = [TRANSFER_TOPIC, null, ethers.hexZeroPad(ethers.getAddress(toAddress).toLowerCase(), 32)];
    // Note: ethers v6 expects topics as hex values; second arg null => any from
    const filter = {
      address: tokenAddr,
      fromBlock,
      toBlock: current,
      topics: [TRANSFER_TOPIC, null, ethers.hexZeroPad(ethers.getAddress(toAddress).toLowerCase(), 32)],
    };
    const logs = await provider.getLogs(filter);
    if (!logs || logs.length === 0) return null;
    // iterate newest first
    for (let i = logs.length - 1; i >= 0; i--) {
      const lg = logs[i];
      // decode data to get amount
      // data is uint256 amount (32 bytes)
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

async function runOnce() {
  await mongoose.connect(process.env.MONGO_URI, {});

  // find pending entries that are not received and not expired
  const pendings = await PendingModel.find({
    status: "pending",
    expiresAt: { $gt: new Date() },
  }).limit(200);

  if (!pendings.length) {
    console.log("No pending items.");
    await mongoose.disconnect();
    return;
  }

  for (const p of pendings) {
    try {
      const addr = p.address;
      const expectedAmount = Number(p.amount); // e.g., 1.0
      let found = false;
      let foundTx = null;
      for (const [tokenName, tokenAddr] of Object.entries(ACCEPTED_TOKENS)) {
        const token = new ethers.Contract(tokenAddr, ERC20_ABI, provider);
        const decimals = Number(await token.decimals().catch(() => 18));
        const balanceRaw = await token.balanceOf(addr).catch(() => null);
        if (!balanceRaw) continue;
        const balance = Number(balanceRaw) / 10 ** decimals;
        console.log(`Pending ${p.ref} addr ${addr} token ${tokenName} balance=${balance} expected=${expectedAmount}`);
        if (balance + 1e-9 >= expectedAmount) {
          // try to find txHash from logs
          const minAmountRaw = BigInt(Math.floor(expectedAmount * 10 ** decimals)).toString();
          foundTx = await findRecentTransferTx(tokenAddr, addr, minAmountRaw);
          // mark received
          p.status = "received";
          p.txHash = foundTx || p.txHash || null;
          // store which token was used (optional)
          p.token = tokenName;
          await p.save();
          console.log(`Marked received: ${p.ref} token:${tokenName} tx:${foundTx}`);
          found = true;
          break;
        }
      }
      if (!found) {
        console.log(`No sufficient balance found for ${p.ref}`);
      }
    } catch (err) {
      console.error("Error processing pending", p.ref, err?.message || err);
    }
  }

  await mongoose.disconnect();
  console.log("Done.");
}

// Run once (cron/pm2 will run periodically)
runOnce().catch((e) => {
  console.error("Poller fatal:", e);
  process.exit(1);
});
