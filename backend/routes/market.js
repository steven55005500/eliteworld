// server/routes/market.js
const express = require("express");
const axios = require("axios");
const router = express.Router();

const BINANCE_API = "https://api.binance.com/api/v3";
const MAX = 50;

// simple in-memory cache for exchangeInfo symbols
let cachedSymbols = null;
let cachedAt = 0;
const CACHE_MS = 60_000;

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function normalizeList(comma) {
  return String(comma || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

async function getValidSymbols() {
  const now = Date.now();
  if (cachedSymbols && now - cachedAt < CACHE_MS) return cachedSymbols;

  const { data } = await axios.get(`${BINANCE_API}/exchangeInfo`, { timeout: 10000 });
  // Build a set of spot trading symbols (status TRADING)
  const valid = new Set(
    (data.symbols || [])
      .filter((s) => s.status === "TRADING")
      .map((s) => s.symbol.toUpperCase())
  );

  cachedSymbols = valid;
  cachedAt = now;
  return valid;
}

/**
 * GET /api/market/prices?symbols=BTCUSDT,ETHUSDT,...
 * Returns: { prices: [{ symbol, price }], invalidSymbols: string[] }
 */
router.get("/prices", async (req, res) => {
  try {
    const requested = normalizeList(req.query.symbols);
    if (!requested.length) return res.json({ prices: [], invalidSymbols: [] });

    const validSet = await getValidSymbols();

    // quick alias fixups (examples)
    const aliasMap = {
      // user sends SATSUSDT but Binance uses 1000SATSUSDT
      "SATSUSDT": "1000SATSUSDT",
    };

    // apply alias map, then filter by real listings
    const mapped = requested.map((s) => aliasMap[s] || s);
    const validSymbols = Array.from(new Set(mapped.filter((s) => validSet.has(s))));
    const invalidSymbols = Array.from(new Set(mapped.filter((s) => !validSet.has(s))));

    const prices = [];
    if (validSymbols.length) {
      const groups = chunk(validSymbols, MAX);

      for (const g of groups) {
        try {
          const { data } = await axios.get(`${BINANCE_API}/ticker/price`, {
            params: { symbols: JSON.stringify(g) },
            timeout: 10000,
          });

          if (Array.isArray(data)) {
            for (const row of data) {
              if (row?.symbol && row?.price != null) {
                prices.push({ symbol: row.symbol, price: row.price });
              }
            }
          } else if (data?.symbol && data?.price != null) {
            prices.push({ symbol: data.symbol, price: data.price });
          }
        } catch (batchErr) {
          // Batch failed (likely one symbol in 'g' caused it) — fall back to per-symbol
          console.error("Binance batch error:", batchErr?.response?.status, batchErr?.response?.data || batchErr?.message);

          for (const sym of g) {
            try {
              const r = await axios.get(`${BINANCE_API}/ticker/price`, {
                params: { symbol: sym },
                timeout: 8000,
              });
              if (r.data?.symbol && r.data?.price != null) {
                prices.push({ symbol: r.data.symbol, price: r.data.price });
              }
            } catch (oneErr) {
              console.error("Per-symbol fetch failed:", sym, oneErr?.response?.status, oneErr?.response?.data || oneErr?.message);
              // if a symbol fails here, add to invalidSymbols so UI can purge it
              if (!invalidSymbols.includes(sym)) invalidSymbols.push(sym);
            }
          }
        }
      }
    }

    return res.json({ prices, invalidSymbols });
  } catch (e) {
    console.error("❌ /api/market/prices error:", e?.response?.data || e?.message || e);
    return res.status(502).json({ error: "Failed to fetch prices" });
  }
});

module.exports = router;
