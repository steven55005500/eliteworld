// src/admin/pages/ManualDeposit.jsx
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";

export default function ManualDepositPage() {
  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USDT");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (!userId || !amount) {
      setMsg({ type: "error", text: "userId and amount are required" });
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setMsg({ type: "error", text: "Invalid amount" });
      return;
    }

    setLoading(true);
    try {
      const res = await apiAdmin.post("/deposits/manual", { userId, amount: amt, currency, note, method: "manual" });
      setMsg({ type: "success", text: res.data?.message || "Manual deposit created" });
      // navigate to manual deposits list after short delay
      setTimeout(() => navigate("/admin/deposits?method=manual"), 800);
    } catch (err) {
      console.error("manual deposit error", err);
      setMsg({ type: "error", text: err?.response?.data?.message || err?.message || "Failed to create deposit" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-2">Create Manual Deposit</h1>
      <p className="text-sm text-gray-500 mb-4">Create a manual (admin) deposit and credit the user immediately.</p>

      {msg && (
        <div className={`p-3 rounded mb-4 ${msg.type === "error" ? "bg-red-50 border border-red-200 text-red-700" : "bg-green-50 border border-green-200 text-green-700"}`}>
          {msg.text}
        </div>
      )}

      <form onSubmit={submit} className="bg-white p-4 rounded-lg shadow space-y-3">
        <div>
          <label className="text-sm text-gray-600">UserId</label>
          <input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="user123" className="w-full border rounded px-3 py-2" />
        </div>

        <div>
          <label className="text-sm text-gray-600">Amount</label>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50" type="number" step="0.0001" className="w-full border rounded px-3 py-2" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-sm text-gray-600">Currency</label>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full border rounded px-3 py-2">
              <option value="USDT">USDT</option>
              <option value="BUSD">BUSD</option>
              <option value="INR">INR</option>
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600">Method</label>
            <input readOnly value="manual" className="w-full border rounded px-3 py-2 bg-gray-50" />
          </div>
        </div>

        <div>
          <label className="text-sm text-gray-600">Note (optional)</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason or admin note" className="w-full border rounded px-3 py-2" />
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => navigate("/admin/deposits?method=manual")} className="px-4 py-2 rounded border">Cancel</button>
          <button type="submit" disabled={loading} className="px-4 py-2 rounded bg-blue-600 text-white">{loading ? "Creating…" : "Create Manual Deposit"}</button>
        </div>
      </form>
    </div>
  );
}
