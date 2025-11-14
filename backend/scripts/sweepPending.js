// scripts/sweepPending.js

require("dotenv").config();
const mongoose = require("mongoose");
const Pending = require("../models/Pending");
const { HDNodeWallet, ethers } = require("ethers");

(async () => {
  await mongoose.connect(process.env.MONGO_URI, {});

  const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC_HTTP);

  // BSC-USD token contract (fixed)
  const TOKEN_CONTRACT = "0x55d398326f99059ff775485246999027b3197955";

  const token = new ethers.Contract(
    TOKEN_CONTRACT,
    [
      "function transfer(address to, uint256 value) returns (bool)",
      "function balanceOf(address account) view returns (uint256)",
      "function decimals() view returns (uint8)"
    ],
    provider
  );

  const master = process.env.MASTER_SWEEP_ADDRESS;
  if (!master) throw new Error("MASTER_SWEEP_ADDRESS not set");

  // Get token decimals
  const decimals = Number(await token.decimals());

  const pendings = await Pending.find({
    status: "received",
    swept: false,
    derivationIndex: { $ne: null }
  }).limit(20);

  if (!pendings.length) {
    console.log("No pending sweep transactions.");
    process.exit(0);
  }

  for (const p of pendings) {
    try {
      const idx = p.derivationIndex;

      // HD Wallet derive child address
      const root = HDNodeWallet.fromPhrase(process.env.HD_MNEMONIC);
      const basePath = process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0";
      const child = root.derivePath(`${basePath}/${idx}`);

      const signer = child.connect(provider);
      const tokenWithSigner = token.connect(signer);

      // Check BNB gas balance
      const bnb = Number(
        ethers.formatEther(await provider.getBalance(child.address))
      );

      if (bnb < 0.0005) {
        console.log(`⛔ Not enough BNB for gas at ${child.address} — has ${bnb}`);
        continue;
      }

      // Convert deposit amount to token units
      const units = ethers.parseUnits(String(p.amount), decimals);

      // Check token balance
      const bal = await token.balanceOf(child.address);

      if (bal < units) {
        console.log(`⚠️ Token balance insufficient in ${child.address}`);
        continue;
      }

      console.log(`🔄 Sweeping ${p.amount} BSC-USD → ${master}`);

      const tx = await tokenWithSigner.transfer(master, units);
      console.log("➡️ Sweep Tx sent:", tx.hash);

      const receipt = await tx.wait(2);

      // Update DB
      p.swept = true;
      p.sweepTxHash = receipt.transactionHash;
      p.status = "completed";
      await p.save();

      console.log(`✅ Swept ${p.ref} → ${receipt.transactionHash}`);

    } catch (err) {
      console.error("❌ Sweep error for", p.ref, ":", err?.message || err);
    }
  }

  await mongoose.disconnect();
  process.exit(0);
})();
