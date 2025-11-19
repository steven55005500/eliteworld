// src/user/pages/Dashboard.jsx
import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../api/userAxios";
import { setAuthToken } from "../../context/AuthContext"; // ensure path correct

import TopBar from "../components/TopBar";
import BottomNav from "../components/BottomNav";
import DashboardCard from "../components/DashboardCard";
import ROISection from "../components/ROISection";

/* ========= Dashboard ========= */
export default function Dashboard() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exchangeAmount, setExchangeAmount] = useState("");
  const [message, setMessage] = useState("");
  const [activeTab, setActiveTab] = useState("trading");
  const [incomeTotals, setIncomeTotals] = useState({ direct: 0, level: 0 });
  const navigate = useNavigate();

  const n4 = (n) => Number((Number(n) || 0).toFixed(4));

  // small helper to attempt an API call and on 401 try fallback token once
  const callWithFallback = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      // only try fallback if 401
      const status = err?.response?.status;
      if (status === 401) {
        const fallback = localStorage.getItem("sessionToken") || localStorage.getItem("token");
        if (fallback) {
          try {
            setAuthToken(fallback);
            return await fn();
          } catch (err2) {
            // second failure — clear fallback and fall through
            localStorage.removeItem("sessionToken");
            localStorage.removeItem("token");
            setAuthToken(null);
            throw err2;
          }
        }
      }
      throw err;
    }
  };

  useEffect(() => {
    const fetchAll = async () => {
      try {
        setLoading(true);

        const meFn = () => api.get("/auth/me");
        const incomeFn = () => api.get("/income/history").catch(() => ({ data: { history: [] } }));

        const [meRes, incomeRes] = await Promise.all([
          callWithFallback(meFn),
          callWithFallback(incomeFn),
        ]);

        const me = (meRes?.data?.user) ? meRes.data.user : (meRes?.data || {});
        setUser({
          userId: me.userId,
          name: me.name,
          tradePower: n4(me.tradePower),
          totalEarned: n4(me.youEarn ?? me.totalEarned ?? 0),
          dailyEarn: n4(me.dailyEarn ?? 0),
          lots: me.lots || [],
        });

        const rows = incomeRes?.data?.history || [];
        const direct = rows
          .filter((r) => r.type === "Direct")
          .reduce((s, r) => s + Number(r.amount || 0), 0);
        const level = rows
          .filter((r) => r.type?.startsWith("Level "))
          .reduce((s, r) => s + Number(r.amount || 0), 0);
        setIncomeTotals({ direct: n4(direct), level: n4(level) });
      } catch (error) {
        console.error("Error fetching dashboard data:", error);
        // If it's an auth error after retries, clear tokens and redirect to login
        if (error?.response?.status === 401) {
          localStorage.removeItem("sessionToken");
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          setAuthToken(null);
          navigate("/login");
        } else {
          // keep user on page but show nothing
        }
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, [navigate]);

  const handleExchange = async () => {
    const amt = Number(exchangeAmount);
    if (!amt || amt <= 0) return setMessage("Enter a valid amount");
    try {
      // primary call (will be retried internally if 401)
      const res = await callWithFallback(() => api.post("/trade/exchange", { amount: amt }));

      const newTP = n4(res.data.tradePower ?? user?.tradePower ?? 0);
      const newEarned = n4(res.data.balance ?? res.data.totalEarned ?? 0);

      setUser((prev) => ({
        ...prev,
        tradePower: newTP,
        totalEarned: newEarned,
      }));
      setMessage(res.data.message || "Exchanged successfully");
      setExchangeAmount("");

      // optional: re-sync main snapshot (use callWithFallback)
      try {
        const meRes = await callWithFallback(() => api.get("/auth/me"));
        const me = meRes.data.user || meRes.data || {};
        setUser((prev) => ({
          ...prev,
          tradePower: n4(me.tradePower),
          totalEarned: n4(me.youEarn ?? me.totalEarned ?? prev.totalEarned),
          dailyEarn: n4(me.dailyEarn ?? prev.dailyEarn ?? 0),
          lots: me.lots || prev.lots,
        }));
      } catch (e) {
        // ignore re-sync failures silently
      }
    } catch (error) {
      console.error("Exchange failed:", error);
      // if still 401 after fallback, redirect to login
      if (error?.response?.status === 401) {
        localStorage.removeItem("sessionToken");
        localStorage.removeItem("token");
        setAuthToken(null);
        navigate("/login");
        return;
      }
      setMessage(error.response?.data?.message || "Exchange failed");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen text-gray-500">
        Loading Dashboard...
      </div>
    );
  }

  // if user is null after load, push to login (safe-guard)
  if (!user) {
    navigate("/login");
    return null;
  }

  const totalEarned = n4(user?.totalEarned || 0);
  const tradePower = n4(user?.tradePower || 0);
  const dailyEarn = n4(user?.dailyEarn || 0);

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white pb-20">
      <TopBar
        earnedTotal={totalEarned}
        dailyEarn={dailyEarn}
        directIncome={incomeTotals.direct}
        levelIncome={incomeTotals.level}
      />

      <div className="p-4 space-y-6">
        <DashboardCard
          tradePower={tradePower}
          roiBalance={totalEarned}
          setExchangeAmount={setExchangeAmount}
          handleExchange={handleExchange}
          message={message}
        />

        <ROISection lots={user?.lots || []} dailyEarn={dailyEarn} />

        <div className="rounded-2xl bg-violet-50 p-2">
          <div className="grid grid-cols-2 rounded-xl bg-white p-1 shadow-inner">
            <button
              onClick={() => setActiveTab("trading")}
              className={`rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors ${
                activeTab === "trading"
                  ? "bg-violet-100 text-violet-900"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              Ai Trading status
            </button>
            <button
              onClick={() => setActiveTab("power")}
              className={`rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors ${
                activeTab === "power"
                  ? "bg-violet-100 text-violet-900"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              My Trade Power
            </button>
          </div>
        </div>

        {activeTab === "trading" ? (
          <TradingStatusPanel />
        ) : (
          <MyTradePowerPanel
            tradePower={tradePower}
            roiBalance={totalEarned}
            setExchangeAmount={setExchangeAmount}
            handleExchange={handleExchange}
            message={message}
          />
        )}
      </div>

      <BottomNav />
    </div>
  );
}
 
 
function TradingStatusPanel() {
  // ✅ Add up to 200 Binance pairs here
  const [positions, setPositions] = useState([
    { pair: "BTC/USDT", side: "Short", lev: "20X", entry: 97500, time: "11-04 02:07 (UTC-5)" },
    { pair: "ETH/USDT", side: "Short", lev: "15X", entry: 3380, time: "11-04 02:07 (UTC-5)" },
    { pair: "BNB/USDT", side: "Short", lev: "10X", entry: 585, time: "11-04 02:07 (UTC-5)" },
    { pair: "SOL/USDT", side: "Short", lev: "12X", entry: 168.3, time: "11-04 02:07 (UTC-5)" },
    { pair: "XRP/USDT", side: "Short", lev: "10X", entry: 0.557, time: "11-04 02:07 (UTC-5)" },
    { pair: "ADA/USDT", side: "Short", lev: "10X", entry: 0.351, time: "11-04 02:07 (UTC-5)" },
    { pair: "DOGE/USDT", side: "Short", lev: "11X", entry: 0.133, time: "11-04 02:07 (UTC-5)" },
    { pair: "DOT/USDT", side: "Short", lev: "14X", entry: 2.909, time: "11-04 02:07 (UTC-5)" },
    { pair: "TRX/USDT", side: "Short", lev: "10X", entry: 0.1153, time: "11-04 02:07 (UTC-5)" },
    { pair: "AVAX/USDT", side: "Short", lev: "12X", entry: 24.19, time: "11-04 02:07 (UTC-5)" },
    { pair: "LTC/USDT", side: "Short", lev: "10X", entry: 71.3, time: "11-04 02:07 (UTC-5)" },
     { pair: "LINK/USDT", side: "Short", lev: "10X", entry: 12.74, time: "11-04 02:07 (UTC-5)" },
    { pair: "ATOM/USDT", side: "Short", lev: "12X", entry: 6.19, time: "11-04 02:07 (UTC-5)" },
    { pair: "FIL/USDT", side: "Short", lev: "10X", entry: 3.928, time: "11-04 02:07 (UTC-5)" },
    { pair: "ETC/USDT", side: "Short", lev: "10X", entry: 20.64, time: "11-04 02:07 (UTC-5)" },
    { pair: "NEAR/USDT", side: "Short", lev: "11X", entry: 2.174, time: "11-04 02:07 (UTC-5)" },
    { pair: "AAVE/USDT", side: "Short", lev: "12X", entry: 108.1, time: "11-04 02:07 (UTC-5)" },
    { pair: "UNI/USDT", side: "Short", lev: "11X", entry: 5.462, time: "11-04 02:07 (UTC-5)" },
    { pair: "CAKE/USDT", side: "Short", lev: "10X", entry: 1.86, time: "11-04 02:07 (UTC-5)" },
    { pair: "COTI/USDT", side: "Short", lev: "11X", entry: 0.02923, time: "11-04 02:07 (UTC-5)" },
    { pair: "RUNE/USDT", side: "Short", lev: "10X", entry: 0.8420, time: "11-04 00:30 (UTC-5)" },
    { pair: "LRC/USDT", side: "Short", lev: "11X", entry: 0.06697, time: "11-03 11:45 (UTC-5)" },
    { pair: "SUSHI/USDT", side: "Short", lev: "11X", entry: 0.492, time: "11-03 11:33 (UTC-5)" },
    { pair: "BEL/USDT", side: "Short", lev: "11X", entry: 0.2163, time: "11-03 04:48 (UTC-5)" },
    { pair: "RSR/USDT", side: "Short", lev: "11X", entry: 0.00557, time: "11-02 11:18 (UTC-5)" },
    { pair: "KSM/USDT", side: "Long", lev: "12X", entry: 10.68, time: "11-02 06:36 (UTC-5)" },
    { pair: "SNX/USDT", side: "Long", lev: "12X", entry: 1.015, time: "11-02 02:15 (UTC-5)" },
    { pair: "KAVA/USDT", side: "Long", lev: "12X", entry: 0.1282, time: "11-01 17:37 (UTC-5)" },
    { pair: "SXP/USDT", side: "Long", lev: "12X", entry: 0.1107, time: "11-01 11:36 (UTC-5)" },
    { pair: "BAND/USDT", side: "Long", lev: "12X", entry: 0.4995, time: "11-01 04:17 (UTC-5)" },
    { pair: "HOT/USDT", side: "Long", lev: "20X", entry: 0.001153, time: "11-04 02:07 (UTC-5)" },
    { pair: "VET/USDT", side: "Long", lev: "15X", entry: 0.0328, time: "11-04 02:07 (UTC-5)" },
     { pair: "MASK/USDT", side: "Short", lev: "12X", entry: 2.325, time: "11-04 02:07 (UTC-5)" },
    { pair: "BTC/USDT", side: "Short", lev: "20X", entry: 97500, time: "11-04 02:07 (UTC-5)" },
  { pair: "ETH/USDT", side: "Short", lev: "15X", entry: 3380, time: "11-04 02:07 (UTC-5)" },
  { pair: "BNB/USDT", side: "Short", lev: "10X", entry: 585, time: "11-04 02:07 (UTC-5)" },
  { pair: "SOL/USDT", side: "Short", lev: "12X", entry: 168.3, time: "11-04 02:07 (UTC-5)" },
  { pair: "XRP/USDT", side: "Short", lev: "10X", entry: 0.557, time: "11-04 02:07 (UTC-5)" },
  { pair: "ADA/USDT", side: "Short", lev: "10X", entry: 0.351, time: "11-04 02:07 (UTC-5)" },
  { pair: "DOGE/USDT", side: "Short", lev: "11X", entry: 0.133, time: "11-04 02:07 (UTC-5)" },
  { pair: "DOT/USDT", side: "Short", lev: "14X", entry: 2.909, time: "11-04 02:07 (UTC-5)" },
  { pair: "TRX/USDT", side: "Short", lev: "10X", entry: 0.1153, time: "11-04 02:07 (UTC-5)" },
  { pair: "AVAX/USDT", side: "Short", lev: "12X", entry: 24.19, time: "11-04 02:07 (UTC-5)" },
  { pair: "LTC/USDT", side: "Short", lev: "10X", entry: 71.3, time: "11-04 02:07 (UTC-5)" },
   { pair: "LINK/USDT", side: "Short", lev: "10X", entry: 12.74, time: "11-04 02:07 (UTC-5)" },
  { pair: "ATOM/USDT", side: "Short", lev: "12X", entry: 6.19, time: "11-04 02:07 (UTC-5)" },
  { pair: "FIL/USDT", side: "Short", lev: "10X", entry: 3.928, time: "11-04 02:07 (UTC-5)" },
  { pair: "ETC/USDT", side: "Short", lev: "10X", entry: 20.64, time: "11-04 02:07 (UTC-5)" },
  { pair: "NEAR/USDT", side: "Short", lev: "11X", entry: 2.174, time: "11-04 02:07 (UTC-5)" },
  { pair: "AAVE/USDT", side: "Short", lev: "12X", entry: 108.1, time: "11-04 02:07 (UTC-5)" },
  { pair: "UNI/USDT", side: "Short", lev: "11X", entry: 5.462, time: "11-04 02:07 (UTC-5)" },
  { pair: "CAKE/USDT", side: "Short", lev: "10X", entry: 1.86, time: "11-04 02:07 (UTC-5)" },
  { pair: "COTI/USDT", side: "Short", lev: "11X", entry: 0.02923, time: "11-04 02:07 (UTC-5)" },
  { pair: "RUNE/USDT", side: "Short", lev: "10X", entry: 0.842, time: "11-04 00:30 (UTC-5)" },
  { pair: "LRC/USDT", side: "Short", lev: "11X", entry: 0.06697, time: "11-03 11:45 (UTC-5)" },
  { pair: "SUSHI/USDT", side: "Short", lev: "11X", entry: 0.492, time: "11-03 11:33 (UTC-5)" },
  { pair: "BEL/USDT", side: "Short", lev: "11X", entry: 0.2163, time: "11-03 04:48 (UTC-5)" },
  { pair: "RSR/USDT", side: "Short", lev: "11X", entry: 0.00557, time: "11-02 11:18 (UTC-5)" },
  { pair: "KSM/USDT", side: "Long", lev: "12X", entry: 10.68, time: "11-02 06:36 (UTC-5)" },
  { pair: "SNX/USDT", side: "Long", lev: "12X", entry: 1.015, time: "11-02 02:15 (UTC-5)" },
  { pair: "KAVA/USDT", side: "Long", lev: "12X", entry: 0.1282, time: "11-01 17:37 (UTC-5)" },
  { pair: "SXP/USDT", side: "Long", lev: "12X", entry: 0.1107, time: "11-01 11:36 (UTC-5)" },
  { pair: "BAND/USDT", side: "Long", lev: "12X", entry: 0.4995, time: "11-01 04:17 (UTC-5)" },
  { pair: "HOT/USDT", side: "Long", lev: "20X", entry: 0.001153, time: "11-04 02:07 (UTC-5)" },
  { pair: "VET/USDT", side: "Long", lev: "15X", entry: 0.0328, time: "11-04 02:07 (UTC-5)" },
   { pair: "MASK/USDT", side: "Short", lev: "12X", entry: 2.325, time: "11-04 02:07 (UTC-5)" },
  { pair: "EGLD/USDT", side: "Short", lev: "10X", entry: 31.76, time: "11-04 02:07 (UTC-5)" },
  { pair: "GALA/USDT", side: "Long", lev: "15X", entry: 0.01991, time: "11-04 02:07 (UTC-5)" },
  { pair: "SAND/USDT", side: "Long", lev: "12X", entry: 0.318, time: "11-04 02:07 (UTC-5)" },
  { pair: "CHZ/USDT", side: "Long", lev: "10X", entry: 0.067, time: "11-04 02:07 (UTC-5)" },
  { pair: "GRT/USDT", side: "Long", lev: "12X", entry: 0.2035, time: "11-04 02:07 (UTC-5)" },
  { pair: "FLOW/USDT", side: "Long", lev: "12X", entry: 0.4082, time: "11-04 02:07 (UTC-5)" },
  { pair: "APE/USDT", side: "Short", lev: "10X", entry: 1.287, time: "11-04 02:07 (UTC-5)" },
  { pair: "AR/USDT", side: "Short", lev: "14X", entry: 29.14, time: "11-04 02:07 (UTC-5)" },
  { pair: "QTUM/USDT", side: "Short", lev: "12X", entry: 2.714, time: "11-04 02:07 (UTC-5)" },
  { pair: "ALGO/USDT", side: "Short", lev: "11X", entry: 0.1865, time: "11-04 02:07 (UTC-5)" },
  { pair: "AUDIO/USDT", side: "Long", lev: "10X", entry: 0.159, time: "11-04 02:07 (UTC-5)" },
   { pair: "BCH/USDT", side: "Short", lev: "12X", entry: 432, time: "11-04 02:07 (UTC-5)" },
  { pair: "CFX/USDT", side: "Long", lev: "15X", entry: 0.156, time: "11-04 02:07 (UTC-5)" },
  { pair: "CRV/USDT", side: "Short", lev: "10X", entry: 0.263, time: "11-04 02:07 (UTC-5)" },
  { pair: "DODO/USDT", side: "Long", lev: "10X", entry: 0.122, time: "11-04 02:07 (UTC-5)" },
  { pair: "DYDX/USDT", side: "Short", lev: "11X", entry: 1.92, time: "11-04 02:07 (UTC-5)" },
  { pair: "ENJ/USDT", side: "Long", lev: "15X", entry: 0.044, time: "11-04 02:07 (UTC-5)" },
  { pair: "IMX/USDT", side: "Long", lev: "15X", entry: 1.32, time: "11-04 02:07 (UTC-5)" },
  { pair: "INJ/USDT", side: "Short", lev: "11X", entry: 20.22, time: "11-04 02:07 (UTC-5)" },
  { pair: "JOE/USDT", side: "Long", lev: "12X", entry: 0.428, time: "11-04 02:07 (UTC-5)" },
   { pair: "LDO/USDT", side: "Short", lev: "10X", entry: 1.94, time: "11-04 02:07 (UTC-5)" },
  { pair: "MAGIC/USDT", side: "Long", lev: "12X", entry: 0.753, time: "11-04 02:07 (UTC-5)" },
   { pair: "NMR/USDT", side: "Short", lev: "12X", entry: 29.8, time: "11-04 02:07 (UTC-5)" },
  { pair: "OP/USDT", side: "Long", lev: "10X", entry: 2.08, time: "11-04 02:07 (UTC-5)" },
  { pair: "QNT/USDT", side: "Short", lev: "10X", entry: 107.6, time: "11-04 02:07 (UTC-5)" },
   { pair: "STX/USDT", side: "Long", lev: "12X", entry: 1.51, time: "11-04 02:07 (UTC-5)" },
  { pair: "SFP/USDT", side: "Short", lev: "12X", entry: 0.682, time: "11-04 02:07 (UTC-5)" },
  { pair: "THETA/USDT", side: "Long", lev: "11X", entry: 1.57, time: "11-04 02:07 (UTC-5)" },
  { pair: "TIA/USDT", side: "Short", lev: "15X", entry: 5.54, time: "11-04 02:07 (UTC-5)" },
  { pair: "TON/USDT", side: "Short", lev: "10X", entry: 6.92, time: "11-04 02:07 (UTC-5)" },
  { pair: "VTHO/USDT", side: "Long", lev: "15X", entry: 0.0022, time: "11-04 02:07 (UTC-5)" },
  { pair: "XLM/USDT", side: "Long", lev: "11X", entry: 0.108, time: "11-04 02:07 (UTC-5)" },
   { pair: "XTZ/USDT", side: "Long", lev: "12X", entry: 0.928, time: "11-04 02:07 (UTC-5)" },
  { pair: "ZEC/USDT", side: "Short", lev: "10X", entry: 28.5, time: "11-04 02:07 (UTC-5)" },
  { pair: "ZIL/USDT", side: "Short", lev: "12X", entry: 0.0238, time: "11-04 02:07 (UTC-5)" },
  { pair: "ORDI/USDT", side: "Short", lev: "14X", entry: 43.3, time: "11-04 02:07 (UTC-5)" },
  { pair: "SATS/USDT", side: "Long", lev: "20X", entry: 0.00000032, time: "11-04 02:07 (UTC-5)" },
  { pair: "PEPE/USDT", side: "Long", lev: "15X", entry: 0.00000105, time: "11-04 02:07 (UTC-5)" },
  { pair: "FLOKI/USDT", side: "Long", lev: "15X", entry: 0.000178, time: "11-04 02:07 (UTC-5)" },
  { pair: "ARPA/USDT", side: "Short", lev: "11X", entry: 0.047, time: "11-04 02:07 (UTC-5)" },
  { pair: "PENDLE/USDT", side: "Long", lev: "12X", entry: 3.62, time: "11-04 02:07 (UTC-5)" },
  { pair: "BLUR/USDT", side: "Short", lev: "11X", entry: 0.299, time: "11-04 02:07 (UTC-5)" },
  { pair: "WLD/USDT", side: "Short", lev: "12X", entry: 3.22, time: "11-04 02:07 (UTC-5)" },
  { pair: "JTO/USDT", side: "Long", lev: "10X", entry: 2.17, time: "11-04 02:07 (UTC-5)" },
  { pair: "JUP/USDT", side: "Long", lev: "12X", entry: 1.08, time: "11-04 02:07 (UTC-5)" },
  { pair: "YGG/USDT", side: "Long", lev: "10X", entry: 0.579, time: "11-04 02:07 (UTC-5)" },
   { pair: "CELO/USDT", side: "Short", lev: "11X", entry: 0.466, time: "11-04 02:07 (UTC-5)" },
  { pair: "CKB/USDT", side: "Long", lev: "20X", entry: 0.0121, time: "11-04 02:07 (UTC-5)" },
  { pair: "COMP/USDT", side: "Short", lev: "10X", entry: 52.3, time: "11-04 02:07 (UTC-5)" },
  { pair: "CVC/USDT", side: "Long", lev: "10X", entry: 0.139, time: "11-04 02:07 (UTC-5)" },
   { pair: "ICX/USDT", side: "Short", lev: "12X", entry: 0.198, time: "11-04 02:07 (UTC-5)" },
  { pair: "IOTA/USDT", side: "Long", lev: "12X", entry: 0.21, time: "11-04 02:07 (UTC-5)" },
  { pair: "ONE/USDT", side: "Long", lev: "15X", entry: 0.0147, time: "11-04 02:07 (UTC-5)" },
   { pair: "RLC/USDT", side: "Long", lev: "15X", entry: 1.79, time: "11-04 02:07 (UTC-5)" },
  { pair: "SKL/USDT", side: "Short", lev: "10X", entry: 0.038, time: "11-04 02:07 (UTC-5)" },
  { pair: "SYS/USDT", side: "Long", lev: "15X", entry: 0.178, time: "11-04 02:07 (UTC-5)" },
   { pair: "TRB/USDT", side: "Long", lev: "15X", entry: 73.2, time: "11-04 02:07 (UTC-5)" },
  { pair: "TWT/USDT", side: "Short", lev: "11X", entry: 1.19, time: "11-04 02:07 (UTC-5)" },
   { pair: "ZRX/USDT", side: "Short", lev: "12X", entry: 0.339, time: "11-04 02:07 (UTC-5)" },
  ]);

  const [liveRows, setLiveRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [showCount, setShowCount] = useState(6);
  const MAX_SYMBOLS_PER_CALL = 50;
  const REFRESH_MS = 10_000;

  const chunk = (arr, size) => {
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  };


  // put this line near the top of TradingStatusPanel()
const PRICES_URL = "/market/prices"; // same path, but now POST with body

const fetchLive = async () => {
  try {
    const symbols = Array.from(
      new Set(positions.map((p) => p.pair.replace("/", "")).filter(Boolean))
    );

    // ✅ Call your backend proxy
    const resp = await api.get(PRICES_URL, {
      params: { symbols: symbols.join(",") },
    });

    // ✅ UPDATED HERE ↓↓↓
    const { prices = [], invalidSymbols = [] } = resp.data || {};
    if (invalidSymbols.length && process.env.NODE_ENV === "development") {
      console.warn("⚠️ Invalid Binance symbols:", invalidSymbols);
    }

    // Continue as before:
    const flat = Array.isArray(prices) ? prices : [];
    const priceMap = new Map(flat.map((r) => [r.symbol, Number(r.price)]));

    const merged = positions.map((pos) => {
      const symbol = pos.pair.replace("/", "");
      const latest = priceMap.get(symbol);

      let pnl = "—";
      let pnlValue = null;

      if (latest != null && typeof pos.entry === "number") {
        const rawMovePct = ((latest - pos.entry) / pos.entry) * 100;
        const levN = parseInt(String(pos.lev).replace(/x/i, ""), 10) || 1;
        const dir = pos.side?.toLowerCase() === "short" ? -1 : 1;
        const pnlPct = rawMovePct * dir * levN;
        pnl = `${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%`;
        pnlValue = pnlPct;
      }

      return {
        ...pos,
        latest: latest != null ? latest.toFixed(6) : "—",
        pnl,
        pnlValue,
      };
    });

    setLiveRows(merged);
    setLoading(false);
  } catch (e) {
    console.error("Live fetch failed:", e);
  }
};




  useEffect(() => {
    fetchLive();
    const id = setInterval(fetchLive, REFRESH_MS);
    return () => clearInterval(id);
  }, [positions.length]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? liveRows.filter(
          (r) =>
            r.pair.toLowerCase().includes(q) ||
            r.side?.toLowerCase().includes(q)
        )
      : liveRows;

    // ✅ Sort by profit (pnlValue) DESC → profits on top, losses below
    const sorted = [...base].sort((a, b) => {
      const av = typeof a.pnlValue === "number" ? a.pnlValue : -Infinity;
      const bv = typeof b.pnlValue === "number" ? b.pnlValue : -Infinity;
      return bv - av;
    });

    return sorted.slice(0, showCount);
  }, [liveRows, query, showCount]);

  return (
    <div className="space-y-4">
      
      
      <div className="max-h-[520px] overflow-y-auto space-y-4">
        {loading && <div className="text-slate-500">Loading live data…</div>}

        {!loading &&
          filtered.map((t, i) => (
            <div
              key={`${t.pair}-${i}`}
              className="rounded-2xl border border-violet-100 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div className="text-base font-semibold text-slate-800">{t.pair}</div>
                <div className="text-xs text-slate-500">{t.time}</div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    t.side?.toLowerCase() === "long"
                      ? "bg-green-100 text-green-700"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  {t.side}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                  {t.lev}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-slate-400">Entry Price:</div>
                  <div className="font-mono text-slate-800">
                    {typeof t.entry === "number" ? t.entry : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Latest Price:</div>
                  <div className="font-mono text-slate-800">{t.latest}</div>
                </div>
              </div>

              <div
                className={`mt-3 text-right text-lg font-extrabold ${
                  String(t.pnl).startsWith("+") ? "text-green-600" : "text-red-600"
                }`}
              >
                {t.pnl}
              </div>
            </div>
          ))}

        {!loading && filtered.length < (liveRows.length || positions.length) && (
          <div className="pt-2">
            <button
              onClick={() => setShowCount((c) => c + 6)}
              className="w-full rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
            >
              Show more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}


function MyTradePowerPanel() {
  const [rows, setRows] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [roiDaysUsed, setRoiDaysUsed] = React.useState(0);
  const [roiDaysMax, setRoiDaysMax] = React.useState(20); // backend usually 20

  React.useEffect(() => {
    (async () => {
      try {
        // 🔹 get histories + ROI progress together
        const [exchangeRes, depositRes, updateRes] = await Promise.all([
          api.get("/trade/history"),     // { success, history: [...] }
          api.get("/deposit/history"),   // { history: [...] }
          api.get("/trade/update"),      // { roiDaysUsed, roiDaysMax, ... }
        ]);

        const used = Number(updateRes?.data?.roiDaysUsed ?? 0);
        const max  = Number(updateRes?.data?.roiDaysMax ?? 20);
        setRoiDaysUsed(Number.isFinite(used) ? used : 0);
        setRoiDaysMax(Number.isFinite(max) && max > 0 ? max : 20);

        const exList = (exchangeRes.data?.history || []).map((h) => ({
          type: "Exchange to TP",
          amount: Number(h?.amount ?? 0),
          createdAt: h?.createdAt ? new Date(h.createdAt) : new Date(),
        }));

        const depList = (depositRes.data?.history || []).map((d) => ({
          type: "Deposit",
          amount: Number(d?.amount ?? 0),
          createdAt: d?.createdAt ? new Date(d.createdAt) : new Date(),
        }));

        const merged = [...exList, ...depList].sort(
          (a, b) => b.createdAt - a.createdAt
        );

        // 🔹 Day = calendar difference (today=0, yesterday=1, ...)
        // 🔹 Progress = real ROI progress (fills to 100% in 20 days)
        const progressPct = Math.min(
          100,
          Math.max(0, Math.round((used / (max || 20)) * 100))
        );

        const list = merged.map((h) => ({
          ...h,
          day: dayDiffFromToday(h.createdAt),
          progress: progressPct,
        }));

        setRows(list);
      } catch (err) {
        console.error("MyTradePowerPanel load error:", err);
        setRows([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="rounded-2xl bg-white border border-violet-100 p-0 overflow-hidden">
      {/* Header */}
      <div className="px-4 pt-3">
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-400">Ai Trading status</span>
          <span className="text-violet-700 font-semibold">My Trade Power</span>
        </div>
        <div className="mt-2 h-[1px] w-full bg-gradient-to-r from-transparent via-violet-200 to-transparent" />
      </div>

      {/* List */}
      <div className="px-4">
        {loading ? (
          <div className="py-8 text-center text-slate-500">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="py-8 text-center text-slate-400">No records yet</div>
        ) : (
          rows.map((r, idx) => (
            <React.Fragment key={`${r.type}-${r.createdAt?.toISOString?.() || idx}`}>
              <div className="flex items-center justify-between py-5">
                {/* LEFT: circle + text */}
                <div className="flex items-center gap-3">
                  <DayCircle day={r.day} progress={r.progress} />
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="text-slate-700 font-medium">
                        {r.type === "Deposit" ? "Deposit Added" : "Active"}
                      </div>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full ${
                          r.type === "Deposit"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-violet-100 text-violet-700"
                        }`}
                      >
                        {r.type}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {formatYMDHMS(r.createdAt)}
                    </div>
                  </div>
                </div>

                {/* RIGHT: amount + cube */}
                <div className="flex items-center gap-2">
                  <CubeIcon />
                  <div className="text-green-600 font-bold text-lg">
                    +{Number.isFinite(r.amount) ? r.amount.toFixed(4) : "0.0000"}
                  </div>
                </div>
              </div>

              {idx !== rows.length - 1 && <div className="h-px w-full bg-slate-100" />}
            </React.Fragment>
          ))
        )}
      </div>
    </div>
  );
}

/* date helpers */
function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function dayDiffFromToday(d) {
  const date = d instanceof Date ? d : new Date(d);
  const today0 = startOfDay(new Date());
  const that0 = startOfDay(date);
  return Math.max(0, Math.floor((today0 - that0) / 86400000)); // today=0
}

/* formatting helper */
function formatYMDHMS(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/* ring math */
function circleProgress(valuePct) {
  const radius = 16;
  const C = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, Number(valuePct) || 0));
  return { C, offset: C * (1 - pct / 100) };
}

function DayCircle({ day, progress }) {
  const { C, offset } = circleProgress(progress);

  return (
    <div className="relative w-12 h-12 shrink-0 grid place-items-center">
      <svg viewBox="0 0 36 36" className="absolute inset-0 pointer-events-none" aria-hidden="true">
        {/* trail */}
        <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" className="text-violet-200" strokeWidth="3" />
        {/* progress */}
        <circle
          cx="18" cy="18" r="16" fill="none" stroke="currentColor" className="text-violet-500"
          strokeWidth="3" strokeLinecap="round"
          strokeDasharray={`${C} ${C}`} strokeDashoffset={offset}
          transform="rotate(-90 18 18)"
        />
      </svg>

      {/* center text */}
      <div className="leading-none text-center">
        <div className="text-xs font-semibold text-slate-700">{day}</div>
        <div className="text-[10px] text-slate-400 mt-[2px]">Day</div>
      </div>
    </div>
  );
}

function CubeIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" className="w-5 h-5 text-violet-600" fill="currentColor">
      <path d="m239.1 6.3l-208 78c-18.7 7-31.1 25-31.1 45v225.1c0 18.2 10.3 34.8 26.5 42.9l208 104c13.5 6.8 29.4 6.8 42.9 0l208-104c16.3-8.1 26.5-24.8 26.5-42.9V129.3c0-20-12.4-37.9-31.1-44.9l-208-78C262 2.2 250 2.2 239.1 6.3M256 68.4l192 72v1.1l-192 78l-192-78v-1.1zm32 356V275.5l160-65v133.9z" />
    </svg>
  );
}
