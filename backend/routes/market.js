// server/routes/market.js
const express = require("express");
const axios = require("axios");
const router = express.Router();

const BINANCE_API = "https://api.binance.com/api/v3";

// safer defaults
const MAX_CHUNK = 20;          // smaller chunk size to avoid long URLs / provider limits
const SYMBOL_LIMIT = 300;     // maximum symbols accepted from client
const CACHE_MS = 5_000;        // cache prices for 5s to reduce load
const EXCHANGEINFO_CACHE_MS = 60_000; // existing exchangeInfo cache

// simple in-memory caches
let cachedSymbols = null;
let cachedAt = 0;

let pricesCache = null;
let pricesCacheAt = 0;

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
  if (cachedSymbols && now - cachedAt < EXCHANGEINFO_CACHE_MS) return cachedSymbols;

  const { data } = await axios.get(`${BINANCE_API}/exchangeInfo`, { timeout: 10000 });
  const valid = new Set(
    (data.symbols || [])
      .filter((s) => s.status === "TRADING")
      .map((s) => s.symbol.toUpperCase())
  );

  cachedSymbols = valid;
  cachedAt = now;
  return valid;
}

// simple fetch with retries/backoff
async function fetchWithRetry(configFn, retries = 2, baseDelay = 400) {
  let attempt = 0;
  while (true) {
    try {
      return await configFn();
    } catch (err) {
      attempt++;
      const status = err?.response?.status;
      // For 4xx (client) errors, don't retry
      if (status && status >= 400 && status < 500) throw err;
      if (attempt > retries) throw err;
      const delay = baseDelay * Math.pow(2, attempt - 1);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

/**
 * GET /api/market/prices?symbols=BTCUSDT,ETHUSDT,...
 * Returns: { prices: [{ symbol, price }], invalidSymbols: string[] }
 */
router.get("/prices", async (req, res) => {
  try {
    const requested = normalizeList(req.query.symbols);
    if (!requested.length) return res.json({ prices: [], invalidSymbols: [] });

    if (requested.length > SYMBOL_LIMIT) {
      console.warn("/api/market/prices: too many symbols requested:", requested.length);
      return res.status(400).json({ message: `Too many symbols (max ${SYMBOL_LIMIT})` });
    }

    // short-circuit: return cached consolidated prices if fresh
    const now = Date.now();
    if (pricesCache && now - pricesCacheAt < CACHE_MS) {
      // if cached result doesn't include requested symbols we still proceed; this cache is best-effort
      return res.json(pricesCache);
    }

    const validSet = await getValidSymbols();

    // alias map: adapt user symbols to Binance symbols
    const aliasMap = {
      SATSUSDT: "1000SATSUSDT",
    };

    const mapped = requested.map((s) => aliasMap[s] || s);
    const validSymbols = Array.from(new Set(mapped.filter((s) => validSet.has(s))));
    const invalidSymbols = Array.from(new Set(mapped.filter((s) => !validSet.has(s))));

    const prices = [];

    if (validSymbols.length) {
      const groups = chunk(validSymbols, MAX_CHUNK);

      // Process groups sequentially to reduce rate-limit pressure
      for (const g of groups) {
        try {
          const params = { symbols: JSON.stringify(g) };
          const resp = await fetchWithRetry(() =>
            axios.get(`${BINANCE_API}/ticker/price`, { params, timeout: 10000 })
          );

          const data = resp.data;
          if (Array.isArray(data)) {
            for (const row of data) {
              if (row?.symbol && row?.price != null) prices.push({ symbol: row.symbol, price: row.price });
            }
          } else if (data?.symbol && data?.price != null) {
            prices.push({ symbol: data.symbol, price: data.price });
          }
        } catch (batchErr) {
          // Batch failed despite retries — try per-symbol with retries (slower)
          console.error("Binance batch error (after retries):", { chunk: g, err: batchErr?.response?.status || batchErr?.message });
          for (const sym of g) {
            try {
              const r = await fetchWithRetry(() =>
                axios.get(`${BINANCE_API}/ticker/price`, { params: { symbol: sym }, timeout: 8000 })
              );
              if (r.data?.symbol && r.data?.price != null) {
                prices.push({ symbol: r.data.symbol, price: r.data.price });
              }
            } catch (oneErr) {
              console.error("Per-symbol fetch failed (after retries):", sym, oneErr?.response?.status || oneErr?.message);
              if (!invalidSymbols.includes(sym)) invalidSymbols.push(sym);
            }
          }
        }
      }
    }

    const result = { prices, invalidSymbols };
    // warm cache
    pricesCache = result;
    pricesCacheAt = Date.now();

    return res.json(result);
  } catch (e) {
    console.error("❌ /api/market/prices error:", e?.response?.data || e?.message || e);
    return res.status(502).json({ error: "Failed to fetch prices" });
  }
});

module.exports = router;
