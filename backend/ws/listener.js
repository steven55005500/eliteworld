// ws/listener.js
const { ethers } = require("ethers");
const Pending = require("../models/Pending");

async function attachPaymentListener() {
  try {
    const wss = process.env.BSC_WSS;
    const usdtAddr = process.env.USDT_CONTRACT;
    if (!wss || !usdtAddr) {
      console.log("⚠️  BSC listener disabled (missing BSC_WSS or USDT_CONTRACT)");
      return;
    }

    const provider = new ethers.WebSocketProvider(wss);
    const usdt = new ethers.Contract(
      usdtAddr,
      ["event Transfer(address indexed from, address indexed to, uint256 value)"],
      provider
    );

    const confirmations = Number(process.env.CONFIRMATIONS_REQUIRED || 2);

    usdt.on("Transfer", async (from, to, value, event) => {
      try {
        const toLc = (to || "").toLowerCase();
        const pending = await Pending.findOne({
          address: toLc,
          status: "pending",
          expiresAt: { $gt: new Date() },
        }).sort({ createdAt: -1 });

        if (!pending) return;

        const amount = Number(ethers.formatUnits(value, 18));
        if (amount + 1e-9 < Number(pending.amount)) return;

        console.log(`💰 Transfer detected for ${pending.ref} — waiting ${confirmations} confs...`);

        await provider.waitForTransaction(event.transactionHash, confirmations);

        pending.status = "received";
        pending.txHash = event.transactionHash;
        await pending.save();

        console.log(`✅ Deposit received & confirmed for ref ${pending.ref}`);
      } catch (err) {
        console.error("listener error:", err);
      }
    });

    provider._websocket?.on("close", () => {
      console.warn("⚠️  WebSocket closed — reconnecting...");
      setTimeout(attachPaymentListener, 5000);
    });

    console.log("👂 BSC listener attached for USDT transfers");
  } catch (e) {
    console.error("attachPaymentListener failed", e);
  }
}

module.exports = { attachPaymentListener };
