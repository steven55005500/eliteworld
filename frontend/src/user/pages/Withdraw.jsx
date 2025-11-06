import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import axios from "axios";
import bnbLogo from "../assets/usdt.png";

const Withdraw = () => {
  const location = useLocation();
  const [balance, setBalance] = useState(0);
  const [amount, setAmount] = useState("");
  const [wallet, setWallet] = useState("");
  const [loading, setLoading] = useState(false);

  const API_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";
  const token = localStorage.getItem("token");

  const getNum = (v) => Number(v ?? 0) || 0;

  // ✅ Fetch full "You Earned" balance
  const fetchUserBalance = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const u = res.data?.user || res.data || {};
      // backend sometimes returns `youEarn`, sometimes `totalEarned`
      // pick whichever is present; DON'T double count direct/level if already added server-side
      const earned =
        getNum(u.youEarn) !== 0
          ? getNum(u.youEarn)
          : getNum(u.totalEarned);

      setBalance(earned);
    } catch (err) {
      console.error("❌ Error fetching user balance:", err);
      setBalance(0);
    }
  };

  useEffect(() => {
    fetchUserBalance();
  }, []);

  const handleAllAmount = () => setAmount(Number(balance).toFixed(2));

  const handleExchangeToTP = async () => {
    if (balance <= 0) return alert("No balance available to exchange!");
    if (!window.confirm(`Exchange $${balance.toFixed(2)} to TP balance?`)) return;

    try {
      setLoading(true);
      const res = await axios.post(
        `${API_URL}/api/trade/exchange`,
        { amount: balance },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (res.data.success) {
        alert(res.data.message || "Exchange successful!");
        // server typically returns `balance` (new totalEarned) or `totalEarned`
        const newBal = getNum(res.data.balance ?? res.data.totalEarned);
        setBalance(newBal);
        setTimeout(fetchUserBalance, 600);
      } else {
        alert(res.data.message || "Exchange failed");
      }
    } catch (err) {
      console.error("Exchange error:", err);
      alert(err.response?.data?.message || "Server error");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!amount || Number(amount) < 1) return alert("Minimum $1 required to withdraw!");
    if (!wallet?.startsWith("0x")) return alert("Enter valid BSC (0x...) address!");

    try {
      setLoading(true);
      const res = await axios.post(
        `${API_URL}/api/withdraw/request`,
        { amount: Number(amount), wallet },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (res.data.success) {
        alert(res.data.message || "Withdrawal successful!");
        const newBal = getNum(res.data.newBalance);
        setBalance(newBal);
        setAmount("");
        setWallet("");
        setTimeout(fetchUserBalance, 600);
      } else {
        alert(res.data.message || "Withdrawal failed!");
      }
    } catch (err) {
      console.error("Withdraw error:", err);
      alert(err.response?.data?.message || "Server error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center pt-10 px-4">
      <div className="bg-white rounded-2xl shadow-lg p-6 w-full max-w-md text-center">
        <p className="text-gray-500 text-sm">You Earned Balance:</p>
        <h2 className="text-3xl font-bold text-gray-800 mt-1">
          ${Number(balance || 0).toFixed(4)}
        </h2>

        <button
          type="button"
          onClick={handleExchangeToTP}
          disabled={loading || balance <= 0}
          className="mt-4 w-full bg-blue-500 hover:bg-blue-600 text-white py-2.5 rounded-lg font-semibold transition"
        >
          <img src={bnbLogo} alt="USDT" className="w-5 h-5 inline mr-2" />
          {loading ? "Processing..." : "Exchange to TP"}
        </button>

        <form onSubmit={handleSubmit} className="mt-6 text-left">
          <div className="flex justify-between text-gray-600 text-sm mb-1">
            <label>Withdraw amount</label>
            <button
              type="button"
              onClick={handleAllAmount}
              className="text-blue-600 font-medium hover:underline"
            >
              All Amount
            </button>
          </div>

          <input
            type="number"
            min="1"
            placeholder="Min $1 USDT"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-400 outline-none mb-4"
          />

          <label className="text-gray-600 text-sm mb-1 block">
            BSC-USDT Receiving address:
          </label>
          <input
            type="text"
            placeholder="Eg. 0x4df...3das"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-400 outline-none mb-6"
          />

          <button
            type="submit"
            disabled={loading}
            className={`w-full ${
              loading ? "bg-gray-400" : "bg-green-500 hover:bg-green-600"
            } text-white font-semibold py-3 rounded-full transition`}
          >
            {loading ? "Processing..." : "Continue"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default Withdraw;
