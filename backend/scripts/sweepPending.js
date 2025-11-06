// scripts/sweepPending.js
const mongoose = require("mongoose");
const Pending = require("../models/Pending");
const { HDNodeWallet, ethers } = require("ethers");

require("dotenv").config();

(async () => {
  await mongoose.connect(process.env.MONGO_URI, {});

  const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC_HTTP);
  const usdt = new ethers.Contract(
    process.env.USDT_CONTRACT,
    ["function transfer(address to, uint256 value) returns (bool)"],
    provider
  );

  const master = process.env.MASTER_SWEEP_ADDRESS;
  if (!master) throw new Error("MASTER_SWEEP_ADDRESS not set");

  // Find received pendings not yet swept
  const pendings = await Pending.find({ status: "received", swept: false, derivationIndex: { $ne: null } }).limit(10);

  for (const p of pendings) {
    try {
      const idx = p.derivationIndex;
      const root = HDNodeWallet.fromPhrase(process.env.HD_MNEMONIC);
      const child = root.derivePath(`${process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0"}/${idx}`);

      // Need signer with private key
      const signer = child.connect(provider);
      const usdtWithSigner = usdt.connect(signer);

      // Check BNB balance for gas
      const bnbBal = Number(ethers.formatEther(await provider.getBalance(child.address)));
      if (bnbBal < 0.00005) {
        console.log(`child ${child.address} has low BNB (${bnbBal}) — skipping sweep (need gas).`);
        continue;
      }

      const amountUnits = ethers.parseUnits(String(p.amount), 18);
      const tx = await usdtWithSigner.transfer(master, amountUnits, {
        // optional gasLimit/gasPrice tuning
      });
      console.log("sweep tx sent:", tx.hash);
      const receipt = await tx.wait(2); // wait 2 confs
      p.swept = true;
      p.sweepTxHash = receipt.transactionHash;
      await p.save();
      console.log("swept", p.ref, "->", receipt.transactionHash);
    } catch (err) {
      console.error("sweep error for", p.ref, err?.message || err);
    }
  }

  await mongoose.disconnect();
  process.exit(0);
})();
