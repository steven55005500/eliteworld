// src/admin/pages/Deposits.jsx
import React, { useEffect, useRef, useState } from "react";
import { format } from "date-fns"; // optional, remove if not installed
import apiAdmin from "../../api/axiosAdmin";

/**
 * Admin Deposits Page
 * - Server-side pagination + search + filters
 * - View deposit details modal
 * - Approve / Reject with confirmation and optimistic update
 *
 * NOTE: This uses Tailwind classes. Make sure Tailwind is configured.
 * Adjust apiAdmin endpoints if your backend routes differ.
 */

const DEFAULT_LIMIT = 12;

export default function DepositsPage() {
  const [deposits, setDeposits] = useState([]);
  const [total, setTotal] = useState(0);

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);

  const [q, setQ] = useState("");
  const qRef = useRef("");
  const searchTimer = useRef(null);

  const [statusFilter, setStatusFilter] = useState("all"); // all | pending | confirmed | rejected
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  const [selectedDeposit, setSelectedDeposit] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [confirmAction, setConfirmAction] = useState(null);
  // confirmAction = { type: 'approve'|'reject', depositId, label }

  const abortRef = useRef(null);

  // Fetch list
  const fetchDeposits = async (opts = {}) => {
    setErrMsg("");
    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setLoading(true);
    try {
      const params = {
        page: opts.page ?? page,
        limit: opts.limit ?? limit,
      };
      if ((opts.q ?? qRef.current)?.trim()) params.q = (opts.q ?? qRef.current).trim();
      if ((opts.status ?? statusFilter) && (opts.status ?? statusFilter) !== "all")
        params.status = opts.status ?? statusFilter;
      if ((opts.from ?? fromDate)) params.from = opts.from ?? fromDate;
      if ((opts.to ?? toDate)) params.to = opts.to ?? toDate;

      const res = await apiAdmin.get("/deposits", {
        params,
        signal: ac.signal,
      });
      // expect: { data: { items: [], total: 0 } } or adapt to your API
      const items = res.data?.items ?? res.data ?? [];
      const tot = res.data?.total ?? res.data?.count ?? items.length;
      setDeposits(items);
      setTotal(Number(tot) || 0);
      // adjust page if server returned fewer pages (optional)
      setPage(Number(params.page));
    } catch (err) {
      if (err?.name === "CanceledError" || err?.message === "canceled") {
        // aborted - ignore
      } else {
        console.error("fetchDeposits error", err);
        setErrMsg(
          err?.response?.data?.message ||
            err?.message ||
            "Failed to load deposits"
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeposits({ page: 1 }); // load first page initially
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // when page or limit or filters change
  useEffect(() => {
    fetchDeposits({ page, limit, q: qRef.current });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, statusFilter, fromDate, toDate]);

  // Debounced search
  const onSearchChange = (val) => {
    setQ(val);
    qRef.current = val;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setPage(1);
      fetchDeposits({ page: 1, q: val });
    }, 450);
  };

  // View details
  const openDetails = async (id) => {
    setSelectedDeposit(null);
    setDetailLoading(true);
    try {
      const res = await apiAdmin.get(`/deposits/${id}`);
      setSelectedDeposit(res.data);
    } catch (err) {
      console.error("fetch deposit details", err);
      setErrMsg(
        err?.response?.data?.message || err?.message || "Failed to load details"
      );
    } finally {
      setDetailLoading(false);
    }
  };

  // Approve / Reject helpers
  const triggerAction = (type, depositId) => {
    setConfirmAction({
      type,
      depositId,
      label: type === "approve" ? "Approve deposit" : "Reject deposit",
    });
  };

  const performConfirmedAction = async () => {
    if (!confirmAction) return;
    const { depositId, type } = confirmAction;
    setErrMsg("");
    // optimistic update: mark status locally
    const prev = deposits;
    setDeposits((d) =>
      d.map((item) =>
        item._id === depositId ? { ...item, status: type === "approve" ? "confirmed" : "rejected" } : item
      )
    );
    setConfirmAction(null);

    try {
      const path = `/deposits/${depositId}/${type === "approve" ? "approve" : "reject"}`;
      const res = await apiAdmin.post(path);
      // optionally refresh that row with server response:
      const updated = res.data;
      if (updated) {
        setDeposits((d) => d.map((it) => (it._id === depositId ? { ...it, ...updated } : it)));
      }
    } catch (err) {
      // rollback
      setDeposits(prev);
      console.error("action error", err);
      setErrMsg(
        err?.response?.data?.message || err?.message || "Action failed"
      );
    }
  };

  // simple formatting
  const fmtDate = (iso) => {
    try {
      // if date-fns installed:
      // return format(new Date(iso), "dd MMM yyyy, HH:mm");
      const d = new Date(iso);
      return d.toLocaleString();
    } catch {
      return iso;
    }
  };

  // pagination helper
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Deposits</h1>
            <p className="text-sm text-gray-500 mt-1">
              Review and manage user deposits — confirm, inspect transactions, or reject.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-sm text-gray-600">Per page</div>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="border rounded px-3 py-1"
            >
              <option value={8}>8</option>
              <option value={12}>12</option>
              <option value={24}>24</option>
              <option value={48}>48</option>
            </select>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white p-4 rounded-lg shadow-sm flex flex-col md:flex-row gap-3 items-center">
          <div className="flex-1 flex gap-2">
            <input
              type="text"
              placeholder="Search by user id, txn id, wallet..."
              value={q}
              onChange={(e) => onSearchChange(e.target.value)}
              className="flex-1 border rounded px-3 py-2 focus:outline-none focus:ring"
            />

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="border rounded px-3 py-2"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div className="flex gap-2 items-center">
            <div className="text-sm text-gray-500">From</div>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="border rounded px-2 py-1"
            />
            <div className="text-sm text-gray-500">To</div>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="border rounded px-2 py-1"
            />
            <button
              onClick={() => {
                setFromDate("");
                setToDate("");
                setPage(1);
              }}
              className="text-sm text-slate-600 hover:underline ml-1"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-lg shadow-sm overflow-x-auto">
          <table className="min-w-full table-auto">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="px-4 py-3 text-left text-sm text-gray-600">User</th>
                <th className="px-4 py-3 text-left text-sm text-gray-600">Amount</th>
                <th className="px-4 py-3 text-left text-sm text-gray-600">Method</th>
                <th className="px-4 py-3 text-left text-sm text-gray-600">Txn / Ref</th>
                <th className="px-4 py-3 text-left text-sm text-gray-600">Status</th>
                <th className="px-4 py-3 text-left text-sm text-gray-600">Date</th>
                <th className="px-4 py-3 text-right text-sm text-gray-600">Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-gray-500">
                    Loading deposits…
                  </td>
                </tr>
              ) : deposits.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-gray-500">
                    No deposits found.
                  </td>
                </tr>
              ) : (
                deposits.map((d) => (
                  <tr key={d._id} className="border-b last:border-b-0">
                    <td className="px-4 py-3 text-sm">
                      <div className="font-medium">{d.user?.name ?? d.userId ?? "—"}</div>
                      <div className="text-xs text-gray-400">{d.user?.email ?? d.user ?? ""}</div>
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <div className="font-medium">{Number(d.amount || 0).toFixed(4)} {d.currency ?? "USDT"}</div>
                      {d.network && <div className="text-xs text-gray-400">{d.network}</div>}
                    </td>
                    <td className="px-4 py-3 text-sm">{d.method ?? "Onchain"}</td>
                    <td className="px-4 py-3 text-sm">
                      <div className="truncate max-w-xs">{d.txnId ?? d.ref ?? "—"}</div>
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="px-4 py-3 text-sm">{fmtDate(d.createdAt ?? d.date ?? d.timestamp)}</td>
                    <td className="px-4 py-3 text-sm text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openDetails(d._id)}
                          className="px-3 py-1.5 text-sm rounded border hover:bg-gray-50"
                        >
                          View
                        </button>

                        {d.status === "pending" && (
                          <>
                            <button
                              onClick={() => triggerAction("approve", d._id)}
                              className="px-3 py-1.5 text-sm rounded bg-green-600 text-white hover:bg-green-500"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => triggerAction("reject", d._id)}
                              className="px-3 py-1.5 text-sm rounded bg-red-600 text-white hover:bg-red-500"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Error */}
        {errMsg && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm p-3 rounded-lg">
            {errMsg}
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between mt-4">
          <div className="text-sm text-gray-600">
            Showing <span className="font-medium">{Math.min((page - 1) * limit + 1, total || 0)}</span>{" "}
            - <span className="font-medium">{Math.min(page * limit, total || 0)}</span> of{" "}
            <span className="font-medium">{total}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(1)}
              disabled={page === 1}
              className="px-3 py-1 rounded border disabled:opacity-50"
            >
              « First
            </button>
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-3 py-1 rounded border disabled:opacity-50"
            >
              ‹ Prev
            </button>
            <div className="px-3 py-1 rounded border text-sm">{page} / {totalPages}</div>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="px-3 py-1 rounded border disabled:opacity-50"
            >
              Next ›
            </button>
            <button
              onClick={() => setPage(totalPages)}
              disabled={page === totalPages}
              className="px-3 py-1 rounded border disabled:opacity-50"
            >
              Last »
            </button>
          </div>
        </div>
      </div>

      {/* Details modal */}
      {selectedDeposit && (
        <Modal onClose={() => setSelectedDeposit(null)} title="Deposit details">
          {detailLoading ? (
            <div className="p-6 text-center">Loading…</div>
          ) : (
            <div className="space-y-3 text-sm">
              <div>
                <div className="text-xs text-gray-500">User</div>
                <div className="font-medium">{selectedDeposit.user?.name ?? selectedDeposit.userId}</div>
                <div className="text-xs text-gray-400">{selectedDeposit.user?.email}</div>
              </div>

              <div>
                <div className="text-xs text-gray-500">Amount</div>
                <div className="font-medium">{Number(selectedDeposit.amount || 0).toFixed(4)} {selectedDeposit.currency ?? "USDT"}</div>
                <div className="text-xs text-gray-400">{selectedDeposit.network}</div>
              </div>

              <div>
                <div className="text-xs text-gray-500">Txn / Ref</div>
                <div className="font-mono text-sm break-all">{selectedDeposit.txnId ?? selectedDeposit.ref}</div>
              </div>

              <div>
                <div className="text-xs text-gray-500">Status</div>
                <StatusBadge status={selectedDeposit.status} />
              </div>

              {selectedDeposit.note && (
                <div>
                  <div className="text-xs text-gray-500">Note</div>
                  <div>{selectedDeposit.note}</div>
                </div>
              )}

              <div>
                <div className="text-xs text-gray-500">Raw payload</div>
                <pre className="text-xs bg-gray-50 p-3 rounded overflow-auto max-h-40">{JSON.stringify(selectedDeposit, null, 2)}</pre>
              </div>

              <div className="flex justify-end gap-2">
                {selectedDeposit.status === "pending" && (
                  <>
                    <button
                      onClick={() => {
                        setSelectedDeposit(null);
                        triggerAction("approve", selectedDeposit._id);
                      }}
                      className="px-4 py-2 rounded bg-green-600 text-white"
                    >
                      Approve
                    </button>

                    <button
                      onClick={() => {
                        setSelectedDeposit(null);
                        triggerAction("reject", selectedDeposit._id);
                      }}
                      className="px-4 py-2 rounded bg-red-600 text-white"
                    >
                      Reject
                    </button>
                  </>
                )}

                <button onClick={() => setSelectedDeposit(null)} className="px-4 py-2 rounded border">
                  Close
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Confirmation dialog */}
      {confirmAction && (
        <ConfirmDialog
          title={confirmAction.label}
          text={`Are you sure you want to ${confirmAction.type} this deposit? This action cannot be undone.`}
          onCancel={() => setConfirmAction(null)}
          onConfirm={performConfirmedAction}
        />
      )}
    </div>
  );
}

/* ---------- Helper / small components ---------- */

function StatusBadge({ status }) {
  const s = (status || "").toLowerCase();
  const mapping = {
    pending: { text: "Pending", cls: "bg-yellow-100 text-yellow-800" },
    confirmed: { text: "Confirmed", cls: "bg-green-100 text-green-800" },
    rejected: { text: "Rejected", cls: "bg-red-100 text-red-800" },
    failed: { text: "Failed", cls: "bg-red-100 text-red-800" },
  };
  const meta = mapping[s] ?? { text: status ?? "Unknown", cls: "bg-gray-100 text-gray-700" };
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${meta.cls}`}>{meta.text}</span>;
}

function Modal({ children, onClose, title }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-lg w-full max-w-2xl mx-4 shadow-lg overflow-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <h3 className="text-lg font-medium">{title}</h3>
          <button onClick={onClose} className="px-3 py-1 rounded hover:bg-gray-100">Close</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

function ConfirmDialog({ title, text, onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onCancel} />
      <div className="relative bg-white rounded-md w-full max-w-md p-6 shadow">
        <h4 className="text-lg font-semibold">{title}</h4>
        <p className="mt-2 text-sm text-gray-600">{text}</p>

        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onCancel} className="px-4 py-2 rounded border">Cancel</button>
          <button onClick={onConfirm} className="px-4 py-2 rounded bg-red-600 text-white">Yes, {title.split(" ")[0]}</button>
        </div>
      </div>
    </div>
  );
}
