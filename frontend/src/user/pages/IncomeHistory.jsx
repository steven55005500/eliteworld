// src/pages/IncomeHistory.jsx
import React, { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import api from "../../api/userAxios";

const IncomeHistory = () => {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAllHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const safeNumber = (v) => {
    // attempt robust parsing: accept numbers, numeric strings, BigNumber-like strings
    if (v === undefined || v === null) return 0;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    // strip commas and non-numeric suffixes (like " USD")
    const cleaned = String(v).replace(/,/g, "").trim();
    // try parseFloat
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  };

  const fetchAllHistory = async () => {
    setLoading(true);
    try {
      // parallel fetch: withdraw, trade (exchange), deposit, income (referrals), roi history
      const [
        withdrawRes,
        tradeRes,
        depositRes,
        incomeRes,
        roiRes,
      ] = await Promise.all([
        api.get("/withdraw/history").catch(() => ({ data: { history: [] } })),
        api.get("/trade/history").catch(() => ({ data: { history: [] } })),
        api.get("/deposit/history").catch(() => ({ data: { history: [] } })),
        api.get("/income/history").catch(() => ({ data: { history: [] } })),
        api.get("/roi/history").catch(() => ({ data: { history: [] } })), // new endpoint
      ]);

      // DEBUG: temporary log to inspect ROI payload (remove in prod)
      console.log("ROI history raw response:", roiRes?.data);

      // Normalize each list into a common shape
      const withdrawHistory =
        withdrawRes.data.history?.map((item) => ({
          _id: item._id,
          type: "Withdraw",
          status: item.status ?? "Processed",
          amount: safeNumber(item.amount || item.value || item.credit),
          createdAt: item.createdAt,
        })) || [];

      const tradeHistory =
        tradeRes.data.history?.map((item) => ({
          _id: item._id,
          type: "Exchange to TP",
          status: item.status ?? "Completed",
          amount: safeNumber(item.amount || item.value),
          createdAt: item.createdAt,
        })) || [];

      const depositHistory =
        depositRes.data.history?.map((item) => ({
          _id: item._id,
          type: "Deposit (Trade Power Buy)",
          status: item.status ?? "Completed",
          amount: safeNumber(item.amount || item.value),
          createdAt: item.createdAt,
        })) || [];

      // Referral incomes (Direct + Level N)
      const incomeHistory =
        incomeRes.data.history?.map((item) => ({
          _id: item._id,
          type: item.type, // "Direct" or "Level 1".."Level 10"
          status: item.status ?? "Credited",
          amount: safeNumber(item.amount || item.value || item.reward),
          createdAt: item.createdAt,
          fromUserId: item.fromUserId,
        })) || [];

      // ROI / Daily earnings history from backend
      const roiHistory =
        roiRes.data.history?.map((item) => {
          // roi endpoint may use different field names: amount | credited | value | reward
          const rawAmount =
            item.amount ??
            item.value ??
            item.credit ??
            item.credited ??
            item.reward ??
            item.total ??
            0;
          return {
            _id: item._id,
            type: item.type || "Daily ROI",
            status: item.status ?? "Credited",
            amount: safeNumber(rawAmount),
            createdAt: item.createdAt,
            lotId: item.lotId,
            dayIndex: item.dayIndex,
            raw: item, // keep raw for debug if needed
          };
        }) || [];

      // Merge & sort desc by createdAt (most recent first)
      const combined = [
        ...withdrawHistory,
        ...tradeHistory,
        ...depositHistory,
        ...incomeHistory,
        ...roiHistory,
      ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      setHistory(combined);
    } catch (err) {
      console.error("Error fetching history:", err);
      setHistory([]);
    } finally {
      setLoading(false);
    }
  };

  // UI helpers
  // show up to 6 decimals; if positive but rounds to 0 at 4 decimals, show <0.0001
  const formatAmount = (n) => {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return "0";
    const abs = Math.abs(num);
    if (abs > 0 && abs < 0.00005) {
      // extremely small -> show as <0.0001 (or <0.00005 threshold)
      return "<0.0001";
    }
    // display 6 decimals but trim trailing zeros
    return num.toFixed(6).replace(/\.?0+$/, "");
  };

  const isWithdraw = (t) => t === "Withdraw";
  const isDeposit = (t) => t?.includes("Deposit");
  const isExchange = (t) => t === "Exchange to TP";
  const isIncome = (t) => t === "Direct" || (t && t.startsWith && t.startsWith("Level "));
  const isRoi = (t) => t === "Daily ROI" || t === "ROI" || (t && t.toLowerCase && t.toLowerCase().includes("roi"));

  const badgeClass = (type) => {
    if (isWithdraw(type)) return "bg-red-100 text-red-600";
    if (isDeposit(type)) return "bg-blue-100 text-blue-600";
    if (isExchange(type)) return "bg-emerald-100 text-emerald-700";
    if (isRoi(type)) return "bg-yellow-100 text-yellow-800";
    if (isIncome(type)) return "bg-purple-100 text-purple-700";
    return "bg-gray-100 text-gray-600";
  };

  const amountClass = (type) => {
    if (isWithdraw(type)) return "text-red-600";
    // ROI and others are credits
    return "text-green-600";
  };

  const signFor = (type, amount) => {
    // Withdrawals negative, everything else positive (show + for credits)
    if (isWithdraw(type)) return "-";
    // For zero amounts show nothing or +
    if (!amount || Number(amount) === 0) return "+";
    return "+";
  };

  return (
    <div className="min-h-screen bg-purple-50 py-6 px-4">
      {/* Header */}
      <div className="flex items-center mb-4">
        <button
          onClick={() => window.history.back()}
          className="flex items-center text-gray-700 hover:text-purple-600"
        >
          <ArrowLeft size={20} className="mr-1" />
          Back
        </button>
        <h2 className="flex-1 text-center font-bold text-lg text-gray-800">
          Income History
        </h2>
      </div>

      <div className="bg-white rounded-2xl shadow-md p-4">
        {loading ? (
          <div className="text-center text-gray-400 py-10">Loading…</div>
        ) : history.length > 0 ? (
          history.map((item) => (
            <div
              key={item._id}
              className="border-b border-gray-200 py-3 last:border-none"
            >
              <div className="flex justify-between items-center">
                <div className="min-w-0">
                  <p className="text-gray-800 font-semibold truncate">{item.type}</p>

                  <div className="flex items-center gap-2 mt-1">
                    <span
                      className={`${badgeClass(item.type)} text-xs font-medium px-2 py-0.5 rounded-full`}
                    >
                      {item.status}
                    </span>

                    {/* Optional extra info for ROI or referral */}
                    <div className="text-gray-400 text-xs">
                      {item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}
                      {isIncome(item.type) && item.fromUserId ? (
                        <span className="ml-2 text-gray-400">• from: {item.fromUserId}</span>
                      ) : null}
                      {isRoi(item.type) && item.dayIndex ? (
                        <span className="ml-2 text-gray-400">• Day {item.dayIndex}</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className={`${amountClass(item.type)} font-semibold text-sm`}>
                  {signFor(item.type, item.amount)} {formatAmount(item.amount)}
                </div>
              </div>
            </div>
          ))
        ) : (
          <div className="text-center text-gray-400 py-10">
            <CheckCircle2 className="mx-auto text-gray-300 mb-2" size={40} />
            <p>No history found</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default IncomeHistory;
