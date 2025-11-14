// scripts/checkBalances.js
require('dotenv').config();
const { HDNodeWallet, ethers } = require('ethers');

(async () => {
  const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC_HTTP || 'https://bsc-dataseed.binance.org');
  const root = HDNodeWallet.fromPhrase(process.env.HD_MNEMONIC);
  const basePath = process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0";
  const TOKEN = process.env.TOKEN_CONTRACT || "0x55d398326f99059ff775485246999027b3197955";

  const token = new ethers.Contract(TOKEN, [
    "function balanceOf(address) view returns (uint256)",
    "function decimals() view returns (uint8)"
  ], provider);

  // change index to the one you want to check (e.g., 8)
  const INDEX = Number(process.argv[2] ?? 8);

  const child = root.derivePath(`${basePath}/${INDEX}`);
  const addr = child.address;
  console.log("Derived address:", addr);

  const bnb = await provider.getBalance(addr);
  console.log("BNB balance:", ethers.formatEther(bnb));

  const decimals = Number(await token.decimals());
  const tokenBal = await token.balanceOf(addr);
  console.log(`Token (${TOKEN}) balance:`, ethers.formatUnits(tokenBal, decimals));

  process.exit(0);
})();
