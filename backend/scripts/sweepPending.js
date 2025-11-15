// scripts/sweepPending.js  (FIXED for ethers v6 derivation)
require("dotenv").config();
const mongoose = require("mongoose");
const Pending = require("../models/Pending");
const { ethers } = require("ethers");

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, {});

    const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC_HTTP || "https://bsc-dataseed.binance.org");
    const TOKEN_CONTRACT = process.env.TOKEN_CONTRACT || "0x55d398326f99059ff775485246999027b3197955";
    const tokenAbi = [
      "function transfer(address to, uint256 value) returns (bool)",
      "function balanceOf(address account) view returns (uint256)",
      "function decimals() view returns (uint8)"
    ];
    const token = new ethers.Contract(TOKEN_CONTRACT, tokenAbi, provider);

    const master = process.env.MASTER_SWEEP_ADDRESS;
    if (!master) throw new Error("MASTER_SWEEP_ADDRESS not set");

    const decimals = Number(await token.decimals());

    // Query pendings: include both 'received' and (optionally) 'pending' if you want
    const pendings = await Pending.find({
      status: { $in: ["received", "pending"] },
      swept: false,
      derivationIndex: { $ne: null }
    }).limit(50);

    if (!pendings.length) {
      console.log("No pending sweep transactions.");
      await mongoose.disconnect();
      process.exit(0);
    }

    for (const p of pendings) {
      try {
        const idx = p.derivationIndex;
        if (typeof idx !== "number" && typeof idx !== "string") {
          console.log("Skipping (no derivationIndex):", p.ref);
          continue;
        }

        // Build path from base + index (ensure base has no leading "m/")
        const baseRaw = process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0";
        const cleanBase = baseRaw.replace(/^m\//i, "").replace(/\/+$/,'');
        const path = `${cleanBase}/${idx}`;

        // Derive signer directly from mnemonic+path (avoids depth errors)
        const mnemonic = process.env.HD_MNEMONIC;
        if (!mnemonic) {
          console.log("HD_MNEMONIC missing - cannot derive child wallets.");
          break;
        }

        const signer = ethers.Wallet.fromPhrase(mnemonic, path).connect(provider);
        const childAddr = signer.address.toLowerCase();

        // Basic sanity: expected address should match p.address (if present)
        if (p.address && p.address.toLowerCase() !== childAddr) {
          console.warn(`Warning: derived address mismatch for ref ${p.ref} (db ${p.address} vs derived ${childAddr}) — proceeding with derived.`);
        }

        // Check BNB for gas
        const bnbBal = Number(ethers.formatEther(await provider.getBalance(childAddr)));
        if (bnbBal < 0.00005) {
          console.log(`⛔ Low gas at ${childAddr} (${bnbBal} BNB) — skipping ${p.ref}`);
          continue;
        }

        // Check token balance (using token contract)
        const units = ethers.parseUnits(String(p.amount), decimals);
        const bal = await token.balanceOf(childAddr);
        if (bal < units) {
          console.log(`⚠️ Token insufficient at ${childAddr} — have ${ethers.formatUnits(bal, decimals)} need ${ethers.formatUnits(units, decimals)} — skipping ${p.ref}`);
          continue;
        }

        // Transfer tokens (connect token contract to signer)
        const tokenWithSigner = token.connect(signer);
        console.log(`🔄 Sweeping ${p.amount} (ref ${p.ref}) from ${childAddr} → ${master}`);
        const tx = await tokenWithSigner.transfer(master, units);
        console.log("➡️ Sweep Tx sent:", tx.hash);
        const receipt = await tx.wait(2);
        console.log("✅ Swept", p.ref, "->", receipt.transactionHash);

        // Update DB record
        p.swept = true;
        p.sweepTxHash = receipt.transactionHash;
        p.status = "completed";
        await p.save();
      } catch (errInner) {
        console.error("❌ Sweep error for", p.ref, ":", errInner?.message || errInner);
      }
    }

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error("Fatal sweepPending error:", err?.message || err);
    try { await mongoose.disconnect(); } catch(e){}
    process.exit(1);
  }
})();
