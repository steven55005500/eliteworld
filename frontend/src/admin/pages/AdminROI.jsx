import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";

export default function AdminROI() {
  const [sum, setSum] = useState({ deposits: 0, depositsCount: 0, roi: 0 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function load() {
    try {
      const [dep, roi] = await Promise.all([
        apiAdmin.get("/deposits/summary"),
        apiAdmin.get("/roi/summary"),
      ]);
      setSum({
        deposits: dep.data.total || 0,
        depositsCount: dep.data.count || 0,
        roi: roi.data.total || 0,
      });
    } catch (e) {
      console.error(e);
    }
  }

  async function runCycle() {
    setBusy(true);
    setMsg("");
    try {
      const { data } = await apiAdmin.post("/roi/run");
      setMsg(`✅ ROI cycle executed: processed=${data.processed || 0}`);
      await load();
    } catch (e) {
      setMsg(e?.response?.data?.message || "Failed to run ROI");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { load(); }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow px-6 py-4 sticky top-0 z-10 flex items-center justify-between">
        <div className="text-xl font-semibold">📈 ROI Management</div>
        <Link to="/admin" className="text-sm text-blue-600 hover:underline">← Back to Admin</Link>
      </header>

      <main className="p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Stat title="Total Deposits" value={`${sum.deposits} USDT`} />
          <Stat title="Deposits Count" value={sum.depositsCount} />
          <Stat title="Total ROI Paid" value={`${sum.roi} USDT`} />
        </div>

        <div className="bg-white p-5 rounded-2xl shadow space-y-3">
          <div className="text-lg font-semibold">Daily ROI Cycle</div>
          <div className="text-sm text-slate-600">This will settle today's ROI for all eligible users.</div>
          <div className="flex gap-3">
            <button onClick={runCycle} disabled={busy} className="px-4 py-2 rounded bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
              {busy ? "Running..." : "Run ROI Cycle"}
            </button>
            {msg && <div className="text-sm">{msg}</div>}
          </div>
        </div>
      </main>
    </div>
  );
}

function Stat({ title, value }) {
  return (
    <div className="bg-white rounded-2xl shadow p-5 border border-gray-100">
      <div className="text-gray-500 text-sm">{title}</div>
      <div className="text-2xl font-bold mt-1">{value}</div>
    </div>
  );
}
