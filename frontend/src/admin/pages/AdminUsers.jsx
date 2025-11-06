import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";

export default function AdminUsers() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const { data } = await apiAdmin.get(`/users?q=${encodeURIComponent(q)}&page=${page}&limit=${limit}`);
      setData(data);
    } catch (e) {
      console.error(e);
      setData({ items: [], total: 0 });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [page]);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow px-6 py-4 sticky top-0 z-10 flex items-center justify-between">
        <div className="text-xl font-semibold">👥 Manage Users</div>
        <Link to="/admin" className="text-sm text-blue-600 hover:underline">← Back to Admin</Link>
      </header>

      <main className="p-6 space-y-4">
        <div className="bg-white p-4 rounded-2xl shadow flex flex-col sm:flex-row gap-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (setPage(1), load())}
            className="border rounded px-3 py-2 flex-1"
            placeholder="Search by name/email/mobile/userId"
          />
          <button onClick={() => { setPage(1); load(); }} className="px-4 py-2 rounded bg-blue-600 text-white">
            Search
          </button>
        </div>

        <div className="bg-white rounded-2xl shadow overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="bg-gray-100 text-gray-600">
                <th className="text-left px-4 py-2">User ID</th>
                <th className="text-left px-4 py-2">Name</th>
                <th className="text-left px-4 py-2">Email</th>
                <th className="text-left px-4 py-2">Mobile</th>
                <th className="text-right px-4 py-2">Trade Power</th>
                <th className="text-right px-4 py-2">Total Earned</th>
                <th className="text-right px-4 py-2">Joined</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Loading…</td></tr>
              ) : data.items.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No users</td></tr>
              ) : (
                data.items.map((u) => (
                  <tr key={u._id || u.userId} className="border-t">
                    <td className="px-4 py-2">{u.userId}</td>
                    <td className="px-4 py-2">{u.name}</td>
                    <td className="px-4 py-2">{u.email || "-"}</td>
                    <td className="px-4 py-2">{u.mobile || "-"}</td>
                    <td className="px-4 py-2 text-right">{Number(u.tradePower || 0).toFixed(2)}</td>
                    <td className="px-4 py-2 text-right">{Number(u.totalEarned || 0).toFixed(4)}</td>
                    <td className="px-4 py-2 text-right">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* pagination */}
        <div className="flex items-center justify-between">
          <div className="text-sm text-slate-600">
            Total: <b>{data.total}</b>
          </div>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 rounded border disabled:opacity-50">Prev</button>
            <div className="px-3 py-1 border rounded bg-white">Page {page}</div>
            <button disabled={data.items.length < limit} onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded border disabled:opacity-50">Next</button>
          </div>
        </div>
      </main>
    </div>
  );
}
