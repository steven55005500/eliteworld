// scripts/checkManyBalances.js
require('dotenv').config();
const { ethers } = require('ethers');

(async () => {
  try {
    const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC_HTTP || 'https://bsc-dataseed.binance.org');
    const mnemonic = process.env.HD_MNEMONIC;
    if (!mnemonic) throw new Error('HD_MNEMONIC not set in .env');

    const basePath = (process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0").replace(/\/+$/,''); // trim trailing slash
    const TOKEN = process.env.TOKEN_CONTRACT || "0x55d398326f99059ff775485246999027b3197955";
    const token = new ethers.Contract(TOKEN, [
      "function balanceOf(address) view returns (uint256)",
      "function decimals() view returns (uint8)"
    ], provider);
    const decimals = Number(await token.decimals());

    const from = Number(process.argv[2] || 1);
    const to = Number(process.argv[3] || 8);

    for (let i = from; i <= to; i++) {
      try {
        const path = `${basePath}/${i}`;
        // create wallet directly from mnemonic + path
        const wallet = ethers.Wallet.fromPhrase(mnemonic, path).connect(provider);
        const addr = wallet.address;
        const bnb = await provider.getBalance(addr);
        const tokenBal = await token.balanceOf(addr);
        console.log(`INDEX ${i}  | ADDR: ${addr}`);
        console.log(`  BNB: ${ethers.formatEther(bnb)}`);
        console.log(`  TOKEN (${TOKEN}): ${ethers.formatUnits(tokenBal, decimals)}`);
        console.log('---------------------------');
      } catch (errIndex) {
        console.error('err at index', i, errIndex?.message || errIndex);
      }
    }
  } catch (err) {
    console.error('Fatal error:', err?.message || err);
  } finally {
    process.exit(0);
  }
})();
