import React, { useState, useEffect } from "react";
import axios from "axios";

// ConnectTelegram.jsx
// Simple, secure UI to generate a one-time Telegram auth code from the site backend
// Requirements:
// - User must be authenticated (cookie or Authorization header handled globally by your app)
// - Backend endpoint: POST /api/telegram/generate-code -> { code, expiresAt }

export default function ConnectTelegram() {
  const [loading, setLoading] = useState(false);
  const [code, setCode] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let t;
    if (copied) {
      t = setTimeout(() => setCopied(false), 2000);
    }
    return () => clearTimeout(t);
  }, [copied]);

  // Countdown remaining time in seconds
  const getRemainingSeconds = () => {
    if (!expiresAt) return 0;
    const diff = new Date(expiresAt).getTime() - Date.now();
    return Math.max(0, Math.floor(diff / 1000));
  };

  useEffect(() => {
    let timer;
    if (expiresAt) {
      timer = setInterval(() => {
        if (getRemainingSeconds() <= 0) {
          setCode(null);
          setExpiresAt(null);
          clearInterval(timer);
        }
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [expiresAt]);

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    setCode(null);
    setExpiresAt(null);
    try {
      const resp = await axios.post("/api/telegram/generate-code");
      // Expect: { code, expiresAt }
      if (resp?.data?.code) {
        setCode(resp.data.code);
        setExpiresAt(resp.data.expiresAt);
      } else {
        setError("Unexpected server response. Try again.");
      }
    } catch (err) {
      console.error(err?.response || err);
      setError(err?.response?.data?.error || "Failed to generate code. Make sure you are logged in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch (err) {
      console.error("Copy failed", err);
      setError("Failed to copy. Select the code and press Ctrl+C.");
    }
  }

  function openTelegram() {
    const botUsername = "@YourBot"; // replace with your bot username
    // open deep link to bot (works on mobile + desktop Telegram app)
    window.open(`https://t.me/${botUsername.replace(/^@/, "")}`, "_blank");
  }

  return (
    <div className="max-w-xl mx-auto bg-white shadow-md rounded-lg p-6">
      <h2 className="text-xl font-semibold mb-2">Connect Telegram</h2>
      <p className="text-sm text-gray-600 mb-4">
        Securely link your Telegram with your site account. The code is a one-time short code that expires
        automatically. Do not share it with anyone.
      </p>

      <div className="flex gap-2 mb-4">
        <button
          onClick={handleGenerate}
          disabled={loading}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-60"
        >
          {loading ? "Generating..." : "Generate Code"}
        </button>

        <button
          onClick={openTelegram}
          className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700"
        >
          Open Telegram
        </button>
      </div>

      {error && (
        <div className="mb-4 text-sm text-red-600">{error}</div>
      )}

      {code ? (
        <div className="border p-4 rounded bg-gray-50">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-gray-500">Your code</div>
              <div className="font-mono text-2xl mt-1">{code}</div>
            </div>

            <div className="flex flex-col items-end">
              <button
                onClick={handleCopy}
                className="px-3 py-1 bg-gray-800 text-white rounded mb-2"
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <div className="text-xs text-gray-500">Expires in {getRemainingSeconds()}s</div>
            </div>
          </div>

          <div className="mt-3 text-sm text-gray-700">
            <div>Open Telegram and message your bot with the command:</div>
            <pre className="bg-white p-2 rounded mt-2 font-mono">/auth {code}</pre>
            <div className="mt-2 text-xs text-gray-500">If the code expires, generate a new one.</div>
          </div>
        </div>
      ) : (
        <div className="text-sm text-gray-500">No active code. Click Generate Code to create one.</div>
      )}

      <div className="mt-4 text-xs text-gray-400">
        Tip: If Telegram does not show an immediate confirmation, try sending <code>/auth {code || "<CODE>"}</code> again or
        contact support.
      </div>
    </div>
  );
}
