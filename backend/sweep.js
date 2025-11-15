// sweep.js
require('dotenv').config();
const { ethers } = require('ethers');

const PRIVATE_KEY = process.env.PRIVATE_KEY;
const ADMIN = process.env.MASTER_SWEEP_ADDRESS;
const TOKEN = process.env.TOKEN_CONTRACT;
const RPC = process.env.BSC_RPC_HTTP;

if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY missing in .env");

const provider = new ethers.JsonRpcProvider(RPC);
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

const token = new ethers.Contract(TOKEN, [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function transfer(address to, uint256 amount) returns (bool)"
], wallet);

(async () => {
  console.log("Wallet:", wallet.address);

  const decimals = await token.decimals();
  const bal = await token.balanceOf(wallet.address);
  console.log("Token balance:", ethers.formatUnits(bal, decimals));

  if (bal == 0n) return console.log("No tokens to sweep.");

  const bnb = await provider.getBalance(wallet.address);
  console.log("BNB balance:", ethers.formatEther(bnb));

  if (bnb < ethers.parseEther("0.0005")) {
    return console.log("Not enough BNB for gas. Add ~0.001 BNB and retry.");
  }

  console.log("Sending tokens →", ADMIN);
  const tx = await token.transfer(ADMIN, bal);
  console.log("Tx sent:", tx.hash);

  const r = await tx.wait(2);
  console.log("Confirmed:", r.transactionHash);
})();
