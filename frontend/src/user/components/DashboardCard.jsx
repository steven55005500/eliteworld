import React, { useState, useEffect } from "react";
import api from "../api/axios";           // ⬅️ use the configured axios instance
import DepositModal from "./DepositModal";
import { FileText } from "lucide-react";

const DashboardCard = () => {
  const [isDepositOpen, setDepositOpen] = useState(false);
  const [tradeData, setTradeData] = useState({
    tradePower: 0,
    totalEarned: 0,
    lastSettlement: "",
  });

  // ✅ Fetch trade/user data on mount (single call)
  useEffect(() => {
    let cancelled = false;

    const fetchUserTrade = async () => {
      try {
        const { data } = await api.get("/auth/me"); // interceptor adds Authorization + handles refresh
        const user = data.user || data;
        if (cancelled) return;

        setTradeData({
          tradePower: Number(user.tradePower) || 0,
          totalEarned: Number(user.totalEarned) || 0,
          lastSettlement:
            user.lastSettlement ||
            new Date().toLocaleString("en-US", {
              hour12: true,
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            }),
        });
      } catch (err) {
        // 401s are handled (refresh or redirect) by interceptor; just log for debugging
        console.debug("Error fetching user trade data:", err?.response?.data || err.message);
      }
    };

    fetchUserTrade();
    return () => { cancelled = true; };
  }, []);

  // ✅ Reuse after successful deposit
  const refetchAfterDeposit = async () => {
    try {
      const { data } = await api.get("/auth/me");
      const user = data.user || data;
      setTradeData({
        tradePower: Number(user.tradePower) || 0,
        totalEarned: Number(user.totalEarned) || 0,
        lastSettlement:
          user.lastSettlement ||
          new Date().toLocaleString("en-US", {
            hour12: true,
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
      });
    } catch (e) {
      console.debug("Refetch after deposit failed:", e?.response?.data || e.message);
    }
  };

  // ✅ Calculate ROI based on TP
  const getDailyROI = (tp) => {
    if (tp >= 3000) return 7.0;
    if (tp >= 300)  return 6.5;
    if (tp >= 20)   return 6.0;
    return 5.5;
  };

  const { tradePower, totalEarned, lastSettlement } = tradeData;
  const roi = getDailyROI(tradePower);
  const dailyEarn = (tradePower * roi) / 100;

  return (
    <>
      <div className="text-center bg-gradient-to-b from-purple-50 to-white mt-3 mx-2 rounded-2xl p-4 shadow">
        {/* ✅ TP (Trade Power) */}
        <h3 className="text-gray-500 font-semibold">TP (Trade Power)</h3>
        <div className="text-4xl font-bold text-black mt-2">
          ${tradePower.toFixed(2)}
        </div>

        {/* ✅ Daily Earnings */}
        <p className="text-gray-600 text-sm mt-2 flex items-center justify-center gap-2">
          Daily Earn:
          <span className="text-green-500 font-semibold">
            ${dailyEarn.toFixed(2)} (+{roi}%)
          </span>
          <button
            onClick={() => (window.location.href = "/income-history")}
            className="flex items-center gap-1 text-purple-500 font-semibold hover:text-purple-700 transition"
          >
            <FileText size={16} />
            History
          </button>
        </p>

        <p className="text-xs text-gray-400 mt-1">
          Last Settlement: {lastSettlement || "N/A"}
        </p>

        {/* ✅ Action Buttons */}
        <div className="flex flex-wrap justify-center gap-3 mt-3">
          {/* Buy TP */}
          <button
            onClick={() => setDepositOpen(true)}
            className="bg-green-500 text-white px-5 py-2 rounded-xl font-semibold hover:bg-green-600 transition"
          >
            Buy TP
          </button>

          {/* Refer & Earn */}
          <button
            onClick={() => (window.location.href = "/referral")}
            className="bg-purple-100 text-purple-700 px-5 py-2 rounded-xl font-semibold hover:bg-purple-200 transition"
          >
            Refer & Earn
          </button>
        </div>
      </div>

      {/* ✅ Deposit Modal */}
      <DepositModal
        isOpen={isDepositOpen}
        onClose={() => setDepositOpen(false)}
        onDepositSuccess={refetchAfterDeposit} // refreshed with api instance
      />
    </>
  );
};

export default DashboardCard;
