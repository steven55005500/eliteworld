// src/admin/pages/AdminWithdrawals.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import apiAdmin from "../../api/axiosAdmin";
import { Link } from "react-router-dom";

const TABS = ["pending", "approved", "paid", "rejected"];

export default function AdminWithdrawals() {
  const [status, setStatus] = useState("pending");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const abortRef = useRef(null);

  const fetchList = async () => {
    setErr("");
    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setLoading(true);
    try {
      const r = await apiAdmin.get("/withdrawals", {
        params: { status, page, limit, q },
        signal: ac.signal,
      });
      setRows(r.data?.items || []);
      setTotal(r.data?.total || 0);
    } catch (e) {
      if (e?.name !== "CanceledError" && e?.message !== "canceled") {
        console.error("withdrawals list error", e);
        setErr(e?.response?.data?.message || e?.message || "Failed to load");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchList();
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, page, limit]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil((total || 0) / (limit || 20))),
    [total, limit]
  );

  // Approve & Pay (pending -> paid via backend on-chain transfer)
  const onApprove = async (id) => {
    try {
      await apiAdmin.post(`/withdrawals/${id}/approve`);
      fetchList();
    } catch (e) {
      alert(e?.response?.data?.message || e?.message || "Approve & Pay failed");
    }
  };

  const onReject = async (id) => {
    const note = prompt("Reject note (optional):") || "";
    try {
      await apiAdmin.post(`/withdrawals/${id}/reject`, { note });
      fetchList();
    } catch (e) {
      alert(e?.response?.data?.message || e?.message || "Reject failed");
    }
  };

  // Helper to render BscScan link for a tx hash
  const TxCell = ({ hash }) => {
    if (!hash) return <span className="text-gray-400">-</span>;
    const short = hash.length > 18 ? `${hash.slice(0, 10)}…${hash.slice(-8)}` : hash;
    const href = `https://bscscan.com/tx/${hash}`;
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="underline hover:no-underline text-blue-600"
        title={hash}
      >
        {short}
      </a>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      {/* Topbar */}
      <header className="flex items-center justify-between bg-white shadow-md px-6 py-4 sticky top-0 z-10">
        <div className="text-2xl font-semibold">💸 Withdrawals</div>
        <nav className="flex gap-4 text-sm">
          <Link to="/admin" className="hover:text-blue-600 font-medium">Dashboard</Link>
          <Link to="/admin/users" className="hover:text-blue-600 font-medium">Users</Link>
          <span className="text-gray-400">Withdrawals</span>
        </nav>
      </header>

      <main className="flex-1 p-6">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mb-4">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => { setStatus(t); setPage(1); }}
              className={`px-3 py-1.5 rounded-full text-sm border ${
                status === t
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-gray-700 hover:bg-blue-50 border-gray-200"
              }`}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search userId or wallet…"
              className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm w-64"
            />
            <button
              onClick={() => { setPage(1); fetchList(); }}
              className="px-3 py-1.5 rounded bg-slate-900 text-white text-sm hover:bg-slate-800"
            >
              Search
            </button>
          </div>
        </div>

        {/* List */}
        <div className="bg-white rounded-2xl shadow border border-gray-100 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <Th>#</Th>
                <Th>User ID</Th>
                <Th>Amount</Th>
                <Th>Wallet</Th>
                <Th>Status</Th>
                <Th>TX Hash</Th>
                <Th>Requested</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-gray-500">
                    Loading…
                  </td>
                </tr>
              ) : err ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-red-600">
                    {err}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-gray-500">
                    No records found
                  </td>
                </tr>
              ) : (
                rows.map((r, idx) => (
                  <tr key={r._id} className="border-t">
                    <Td>{(page - 1) * limit + idx + 1}</Td>
                    <Td mono>{r.userId}</Td>
                    <Td>${Number(r.amount || 0).toFixed(4)}</Td>
                    <Td mono className="max-w-[260px] truncate">{r.wallet}</Td>
                    <Td>
                      <span className={`px-2 py-0.5 rounded-full text-xs ${
                        r.status === "pending"  ? "bg-amber-100 text-amber-800" :
                        r.status === "approved" ? "bg-blue-100 text-blue-800"  :
                        r.status === "paid"     ? "bg-green-100 text-green-800" :
                                                  "bg-red-100 text-red-800"
                      }`}>
                        {r.status}
                      </span>
                    </Td>
                    <Td mono className="max-w-[260px] truncate">
                      <TxCell hash={r.txHash} />
                    </Td>
                    <Td>{new Date(r.createdAt).toLocaleString()}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-2 items-center">
                        {r.status === "pending" && (
                          <>
                            <button
                              onClick={() => onApprove(r._id)}
                              className="px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
                              title="Approve & Pay (on-chain, full amount)"
                            >
                              Approve & Pay
                            </button>
                            <button
                              onClick={() => onReject(r._id)}
                              className="px-3 py-1 rounded bg-red-600 text-white hover:bg-red-700"
                            >
                              Reject
                            </button>
                          </>
                        )}

                        {/* Approved is a transient/locked state; actions disabled */}
                        {r.status === "approved" && (
                          <span className="text-gray-400">Processing…</span>
                        )}

                        {(r.status === "paid" || r.status === "rejected") && (
                          <span className="text-gray-400">No actions</span>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="mt-4 flex items-center justify-between">
          <div className="text-sm text-gray-600">
            Total: {total} &nbsp;•&nbsp; Page {page} of {totalPages}
          </div>
          <div className="flex items-center gap-2">
            <select
              value={limit}
              onChange={(e) => { setLimit(parseInt(e.target.value, 10)); setPage(1); }}
              className="px-2 py-1 rounded border border-gray-300 text-sm"
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>{n} / page</option>
              ))}
            </select>
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-gray-300 bg-white disabled:opacity-50"
            >
              Prev
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded border border-gray-300 bg-white disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

/* small table helpers */
function Th({ children }) {
  return <th className="text-left px-4 py-3 font-semibold">{children}</th>;
}
function Td({ children, mono, className = "" }) {
  return (
    <td className={`px-4 py-3 align-top ${mono ? "font-mono" : ""} ${className}`}>
      {children}
    </td>
  );
}
