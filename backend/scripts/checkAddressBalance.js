// scripts/checkAddressBalance.js
require('dotenv').config();
const { ethers } = require('ethers');

(async ()=>{
  const provider = new ethers.JsonRpcProvider(
    process.env.BSC_RPC_HTTP || 'https://bsc-dataseed.binance.org'
  );

  const TOKEN = process.env.TOKEN_CONTRACT || "0x55d398326f99059ff775485246999027b3197955";
  const token = new ethers.Contract(
    TOKEN,
    [
      "function balanceOf(address) view returns(uint256)",
      "function decimals() view returns(uint8)"
    ],
    provider
  );

  const address = process.argv[2];
  if(!address) {
    console.log("Usage: node scripts/checkAddressBalance.js 0xADDRESS");
    process.exit(1);
  }

  // get decimals
  const decimals = await token.decimals();

  // get token balance
  const bal = await token.balanceOf(address);

  console.log(
    address,
    "token balance:",
    ethers.formatUnits(bal, decimals)
  );

  // get BNB balance
  const native = await provider.getBalance(address);
  console.log(
    address,
    "BNB balance:",
    ethers.formatEther(native)
  );

  process.exit(0);
})();
