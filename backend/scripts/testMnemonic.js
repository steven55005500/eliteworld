// scripts/testMnemonic.js
require('dotenv').config();
const { ethers } = require('ethers');

const mnemonic = process.argv[2];     // pass candidate as argument (do NOT paste here)
const idx = process.argv[3] || 8;     // pass index e.g. 8
const baseRaw = process.env.HD_DERIVATION_BASE || "m/44'/60'/0'/0";
const cleanBase = baseRaw.replace(/^m\//i,'').replace(/\/+$/,'');

(async()=>{
  if(!mnemonic){ console.log('Usage: node scripts/testMnemonic.js "<mnemonic words>" 8'); process.exit(1); }
  const path = `${cleanBase}/${idx}`;
  const wallet = ethers.Wallet.fromPhrase(mnemonic, path);
  console.log('Derived address for index', idx, ':', wallet.address.toLowerCase());
  process.exit(0);
})();
