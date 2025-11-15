// checkAddresses.js
import { ethers } from "ethers";

// replace with your mnemonic (but ideally don't paste to remote)
const MNEMONIC = "turtle damage charge wisdom course canyon peasant ten view globe solid phone";

// common derivation paths for Ethereum:
// m/44'/60'/0'/0/i  (ethers default / MetaMask "Legacy")
// m/44'/60'/0'/0/i  (most wallets)
// m/44'/60'/0'/i    (some variants) - but below we show standard
const basePath = "m/44'/60'/0'/0/"; // change if you use another derivation path

for (let i = 0; i < 10; i++) {
  const path = basePath + i;
  const wallet = ethers.Wallet.fromMnemonic(MNEMONIC, path);
  console.log(i, path, wallet.address);
}
