import React, { useEffect, useState } from "react";
import BottomNav from "../components/BottomNav";
import axios from "axios";

function useReferralLink(user) {
  const code = user?.referralId || ""; // <-- ONLY REFERRAL CODE
  const botUsername = "eliteworldtradebot";
  return `https://t.me/${botUsername}?start=${encodeURIComponent(code)}`;
}

export default function FriendsPage({ user }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState(null);

  const userId = user?.userId || user?.id;
  const referralLink = useReferralLink(user);

  useEffect(() => {
    let mounted = true;
    async function fetchStats() {
      if (!userId) {
        setStats(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const resp = await axios.get(
          `/api/referrals/aggregate/${encodeURIComponent(userId)}`
        );
        if (!mounted) return;
        setStats(resp.data);
      } catch (e) {
        console.error("fetchStats error", e);
        setError("Failed to load referral stats.");
        setStats(null);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    fetchStats();
    return () => {
      mounted = false;
    };
  }, [userId]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(referralLink);
      alert("Referral link copied!");
    } catch (e) {
      const el = document.createElement("input");
      el.value = referralLink;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
      alert("Referral link copied (fallback)!");
    }
  }

  async function handleClaim() {
    if (!stats?.claimableAmount || stats.claimableAmount <= 0) {
      return alert("Nothing to claim.");
    }
    if (!userId) return alert("User not identified.");

    setClaiming(true);
    setError(null);
    try {
      const resp = await axios.post("/api/referrals/claim", { userId });

      if (resp.data?.success) {
        // sirf claimableAmount ko clear kar
        setStats((prev) =>
          prev
            ? {
                ...prev,
                claimableAmount: 0,
              }
            : prev
        );

        alert(
          `Claim successful! Paid: $${(resp.data.paid || 0).toFixed(2)}`
        );
      } else {
        alert(resp.data?.message || "Claim failed");
      }

      // fresh stats refetch
      setTimeout(async () => {
        try {
          const r = await axios.get(
            `/api/referrals/aggregate/${encodeURIComponent(userId)}`
          );
          setStats(r.data);
        } catch (e) {}
      }, 600);
    } catch (e) {
      console.error("claim error", e);
      alert("Error claiming — try again later.");
      setError("Claim failed. Try again.");
    } finally {
      setClaiming(false);
    }
  }

  const tableLevels = Array.from({ length: 10 }, (_, i) => {
    const lvl =
      (stats?.levels && stats.levels[i]) || {
        userCount: 0,
        purchaseAmount: 0,
        reward: 0,
      };
    return { level: i + 1, ...lvl };
  });

  // yaha se UI
  return (
    <div className="min-h-screen pb-28 bg-gradient-to-b from-purple-600 to-purple-400 text-white">
      <div className="max-w-xl mx-auto px-4 py-6">
        <h1 className="text-2xl font-bold mb-2 text-center">
          Referral and Earn
        </h1>

        <p className="mb-4 leading-relaxed text-sm">
          Per Referral: Earn $10 bonus when your invitee makes their first TP
          purchase of 50+ TP. Plus, enjoy 1% commission on all purchases made
          by up to 10 levels of their referrals!
        </p>

        <div className="mt-4 mb-6 p-4 bg-white/10 rounded-lg">
          <div className="text-sm mb-2">Your Referral Link</div>
          <div className="flex items-center justify-between bg-white/10 rounded p-3">
            <div className="text-xs break-words mr-3 max-w-xs">
              {referralLink}
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleCopy}
                className="px-3 py-1 bg-white/20 rounded"
              >
                COPY
              </button>
              <a
                href={referralLink}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1 bg-white/20 rounded"
              >
                OPEN
              </a>
            </div>
          </div>
        </div>

        {/* ✅ Card: sirf claimableAmount upar dikh raha hai */}
        <div className="mb-6 p-4 rounded-lg bg-white/10 flex items-center justify-between">
          <div>
            <div className="text-sm">Claimable Referral Bonus</div>
            <div className="text-2xl font-bold">
              ${Number(stats?.claimableAmount || 0).toFixed(2)}
            </div>
            <div className="text-xs opacity-70 mt-1">
              Lifetime earned: ${Number(stats?.totalEarned || 0).toFixed(2)}
            </div>
          </div>
          <div>
            <button
              onClick={handleClaim}
              disabled={claiming || !(stats?.claimableAmount > 0)}
              className={`px-4 py-2 rounded-full transition ${
                stats?.claimableAmount > 0
                  ? "bg-white text-purple-700 hover:scale-105"
                  : "bg-gray-400 text-white/80"
              }`}
            >
              {claiming ? "Claiming..." : "Claim"}
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 text-sm text-red-200">{error}</div>
        )}

        <div className="bg-white/8 rounded-lg overflow-hidden">
          <div className="grid grid-cols-4 gap-2 px-4 py-3 text-xs bg-white/6 font-semibold">
            <div>Sub-Level</div>
            <div>User count</div>
            <div>Purchase amount</div>
            <div>Your Reward</div>
          </div>

          {loading ? (
            <div className="p-6 text-center">Loading...</div>
          ) : (
            tableLevels.map((row) => (
              <div
                key={row.level}
                className="grid grid-cols-4 gap-2 px-4 py-3 text-sm border-t border-white/6"
              >
                <div>{row.level}</div>
                <div>{row.userCount ?? 0}</div>
                <div>
                  {(row.purchaseAmount ?? 0).toLocaleString()}
                </div>
                <div className="text-green-400">
                  ${Number(row.reward ?? 0).toFixed(2)}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-6 text-center text-xs opacity-80">
          @eliteworldtradebot
        </div>
      </div>

      <BottomNav active="friends" />
    </div>
  );
}
