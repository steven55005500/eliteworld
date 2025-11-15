// scanPaths.js
const { HDNode, Wallet } = require("ethers");

// !! Replace the mnemonic only on your local machine. Do NOT paste it anywhere public.
const MNEMONIC = "turtle damage charge wisdom course canyon peasant ten view globe solid phone";

// Common Ethereum derivation path templates to try:
const pathTemplates = [
  "m/44'/60'/0'/0/",  // common (MetaMask legacy)
  "m/44'/60'/0'/",    // variant
  "m/44'/60'/0'/1/",  // sometimes used
  "m/44'/60'/0'/0/0/",// odd double
  "m/44'/60'/0'/0/"   // repeat to be safe
];

// We'll try first 50 indexes for each path template
const INDEXES = 50;

function deriveAddress(mnemonic, fullPath) {
  const node = HDNode.fromPhrase(mnemonic).derivePath(fullPath);
  const wallet = new Wallet(node.privateKey);
  return wallet.address;
}

console.log("Scanning common derivation paths (first " + INDEXES + " addresses each)...\n");

for (const base of pathTemplates) {
  console.log("=== Path base:", base);
  for (let i = 0; i < INDEXES; i++) {
    const path = base + i;
    try {
      const addr = deriveAddress(MNEMONIC, path);
      console.log(i.toString().padStart(2,'0'), path, addr);
    } catch (err) {
      console.error("Error deriving", path, err.message);
    }
  }
  console.log(""); // spacer
}

console.log("Scan finished.");
