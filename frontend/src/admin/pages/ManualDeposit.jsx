// src/admin/pages/ManualDeposit.jsx
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";

export default function ManualDepositPage() {
  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USDT");
  const [note, setNote] = useState("");
  const [txnHash, setTxnHash] = useState("");
  const [txInfo, setTxInfo] = useState(null); // { status: 'success'|'pending'|'not_found'|'failed', confirmations, blockNumber, meta }
  const [verifying, setVerifying] = useState(false);

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);
  const navigate = useNavigate();

  // Verify transaction via backend
  const verifyTx = async () => {
    const hash = (txnHash || "").trim();
    if (!hash) {
      setMsg({ type: "error", text: "Enter tx hash to verify" });
      return;
    }
    setMsg(null);
    setTxInfo(null);
    setVerifying(true);
    try {
      const res = await apiAdmin.get("/deposits/verify-tx", { params: { hash } });
      // expected res.data = { found: true/false, status: 'success'|'pending'|'failed'|'not_found', confirmations, blockNumber, meta }
      setTxInfo(res.data || { status: "not_found" });
      setMsg({ type: "success", text: `Tx check: ${res.data?.status || "unknown"}` });
    } catch (err) {
      console.error("verify tx error", err);
      setMsg({ type: "error", text: err?.response?.data?.message || err?.message || "Failed to verify tx" });
    } finally {
      setVerifying(false);
    }
  };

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

    // If txnHash exists and txInfo not checked, recommend verifying
    if (txnHash && !txInfo) {
      setMsg({ type: "error", text: "Please verify the tx hash first (or clear it)" });
      return;
    }

    setLoading(true);
    try {
      // send txnHash and txInfo (if available) to let backend decide confirmation
      const body = {
        userId,
        amount: amt,
        currency,
        note,
        method: txnHash ? "manual_with_tx" : "manual",
        txnHash: txnHash || undefined,
        txMeta: txInfo?.meta ?? undefined,
      };

      const res = await apiAdmin.post("/deposits/manual", body);
      const respMsg = res.data?.message || "Manual deposit created";
      setMsg({ type: "success", text: respMsg });

      // redirect to manual deposits list (show flagged/pending if applicable)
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
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">Create Manual Deposit</h1>
          <p className="text-sm text-gray-500 mt-1">Create a manual (admin) deposit — optional: verify on-chain tx.</p>
        </div>
        <div>
          <a href="/admin/deposits?method=manual" className="text-sm text-blue-600 hover:underline">View manual deposits</a>
        </div>
      </div>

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
            <input readOnly value={txnHash ? "manual_with_tx" : "manual"} className="w-full border rounded px-3 py-2 bg-gray-50" />
          </div>
        </div>

        <div>
          <label className="text-sm text-gray-600">Tx Hash (optional)</label>
          <div className="flex gap-2">
            <input value={txnHash} onChange={(e) => { setTxnHash(e.target.value.trim()); setTxInfo(null); }} placeholder="0x..." className="flex-1 border rounded px-3 py-2" />
            <button type="button" onClick={verifyTx} disabled={verifying || !txnHash} className="px-4 py-2 rounded bg-indigo-600 text-white disabled:opacity-60">
              {verifying ? "Checking…" : "Verify TX"}
            </button>
            <button type="button" onClick={() => { setTxnHash(""); setTxInfo(null); setMsg(null); }} className="px-3 py-2 rounded border">Clear</button>
          </div>

          {/* txInfo panel */}
          {txInfo && (
            <div className="mt-2 text-sm">
              <div>
                <strong>Status:</strong>{" "}
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                  txInfo.status === "success" ? "bg-green-100 text-green-800"
                  : txInfo.status === "pending" ? "bg-yellow-100 text-yellow-800"
                  : "bg-red-100 text-red-800"
                }`}>{txInfo.status}</span>
                {txInfo.confirmations !== undefined && <span className="ml-2 text-gray-500">({txInfo.confirmations} conf)</span>}
              </div>
              {txInfo.blockNumber !== undefined && <div className="text-xs text-gray-500">Block: {txInfo.blockNumber}</div>}
              {txInfo.meta && (
                <div className="mt-1 text-xs text-gray-500">Gas used: {txInfo.meta?.gasUsed ?? "—"}</div>
              )}
            </div>
          )}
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
