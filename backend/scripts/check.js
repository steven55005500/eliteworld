// check.js (this works in Node.js directly)
const { ethers } = require("ethers");

const MNEMONIC = "turtle damage charge wisdom course canyon peasant ten view globe solid phone";

// Standard ETH path
const basePath = "m/44'/60'/0'/0/";

console.log("Checking first 10 addresses...\n");

for (let i = 0; i < 10; i++) {
  const path = basePath + i;
  const wallet = ethers.Wallet.fromPhrase(MNEMONIC, path);  // ⚠️ NOTE: ethers v6 uses fromPhrase()
  console.log(`${i}: ${wallet.address} (path: ${path})`);
}
