import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";
import Sidebar from "../components/Sidebar";

// Polished AdminPanel (single-file). Uses Tailwind CSS for styling.
// Improvements:
// - Cleaner header with action buttons and last-updated timestamp
// - Compact stat cards with icons and subtle microcopy
// - Loading skeleton
// - Responsive grid and clear CTA buttons
// - Keeps existing Sidebar integration

export default function AdminPanel() {
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalDeposits: 0,
    totalROI: 0,
    systemStatus: "OK",
    lastUpdated: null,
  });
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState("");
  const abortRef = useRef(null);
  const timerRef = useRef(null);

  // Sidebar open state (persist in localStorage)
  const LS_KEY = "admin_sidebar_open";
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const v = localStorage.getItem(LS_KEY);
      return v === null ? true : v === "true";
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, sidebarOpen ? "true" : "false");
    } catch {}
  }, [sidebarOpen]);

  const fetchStats = async () => {
    setErrMsg("");
    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setLoading(true);
    try {
      const usersP = apiAdmin
        .get("/users?limit=1", { signal: ac.signal })
        .then((r) => r.data?.total ?? 0)
        .catch(() => 0);

      const depP = apiAdmin
        .get("/deposits/summary", { signal: ac.signal })
        .then((r) => r.data?.total ?? 0)
        .catch(() => 0);

      const roiP = apiAdmin
        .get("/roi/summary", { signal: ac.signal })
        .then((r) => r.data?.total ?? 0)
        .catch(() => 0);

      const [totalUsers, totalDeposits, totalROI] = await Promise.all([
        usersP,
        depP,
        roiP,
      ]);

      setStats({
        totalUsers,
        totalDeposits,
        totalROI,
        systemStatus: "Active",
        lastUpdated: new Date().toISOString(),
      });
    } catch (err) {
      if (err?.name !== "CanceledError" && err?.message !== "canceled") {
        console.error("Error fetching admin stats:", err);
        setErrMsg(
          err?.response?.data?.message || err?.message || "Failed to fetch admin stats"
        );
        setStats((s) => ({ ...s, systemStatus: "Error" }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
    timerRef.current = setInterval(fetchStats, 60_000);
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Sidebar
        open={sidebarOpen}
        onToggle={() => setSidebarOpen((s) => !s)}
        onClose={() => setSidebarOpen(false)}
      />

      <div
        className={`transition-all duration-200 ease-in-out ${
          sidebarOpen ? "md:ml-64" : "md:ml-16"
        } ml-0`}
      >
        <header className="flex items-center justify-between bg-white shadow px-4 py-3 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen((s) => !s)}
              className="p-2 rounded hover:bg-gray-100"
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            >
              {sidebarOpen ? (
                <span className="text-lg">⬅</span>
              ) : (
                <span className="text-lg">➡</span>
              )}
            </button>

            <div className="flex items-baseline gap-3">
              <h1 className="text-2xl font-semibold">Admin · EliteWorld</h1>
              <span className="text-xs text-gray-400">Control panel</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {stats.lastUpdated && (
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                  <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2" />
                  <circle cx="12" cy="12" r="9" strokeWidth="1.5" />
                </svg>
                <div>
                  Updated&nbsp;
                  <strong>{new Date(stats.lastUpdated).toLocaleTimeString()}</strong>
                </div>
              </div>
            )}

            <button
              onClick={fetchStats}
              className="px-3 py-1.5 rounded bg-slate-900 text-white text-sm hover:bg-slate-800 flex items-center gap-2"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.708" />
                <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5" />
              </svg>
              Refresh
            </button>
          </div>
        </header>

        <main className="p-6 min-h-[calc(100vh-64px)]">
          <section className="max-w-7xl mx-auto space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Overview</h2>
                <p className="text-sm text-gray-500">Quick snapshot of platform health and activity.</p>
              </div>
              <div className="flex items-center gap-2">
                <Link to="/admin/deposits" className="px-3 py-2 rounded bg-green-600 text-white text-sm">View Deposits</Link>
                <Link to="/admin/users" className="px-3 py-2 rounded bg-blue-600 text-white text-sm">Manage Users</Link>
              </div>
            </div>

            {errMsg && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm p-3 rounded-lg">{errMsg}</div>
            )}

            {/* Stat cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <StatCardSimple
                title="Total Users"
                value={loading ? null : stats.totalUsers}
                subtitle="Registered users"
                icon={<UsersIcon />}
              />

              <StatCardSimple
                title="Total Deposits"
                value={loading ? null : `${Number(stats.totalDeposits || 0).toFixed(2)} USDT`}
                subtitle="Confirmed deposits"
                icon={<WalletIcon />}
              />

              <StatCardSimple
                title="Total ROI Paid"
                value={loading ? null : `${Number(stats.totalROI || 0).toFixed(4)} USDT`}
                subtitle="Distributed to users"
                icon={<ChartIcon />}
              />

              <StatCardSimple
                title="System Status"
                value={loading ? null : stats.systemStatus}
                subtitle="Health check"
                icon={<StatusIcon status={stats.systemStatus} />}
              />
            </div>

            {/* Activity + quick actions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white p-5 rounded-2xl shadow">
                <h3 className="text-base font-semibold mb-3">Recent activity</h3>
                <div className="text-sm text-gray-600 space-y-2">
                  <div className="flex items-start gap-3">
                    <div className="text-xs text-slate-400 mt-1">•</div>
                    <div>
                      New user registered — <span className="font-medium">uid: 403824</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="text-xs text-slate-400 mt-1">•</div>
                    <div>Deposit of <span className="font-medium">1.00 USDT</span> detected (on-chain)</div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="text-xs text-slate-400 mt-1">•</div>
                    <div>ROI settlement executed for <span className="font-medium">120 users</span></div>
                  </div>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl shadow flex flex-col gap-3">
                <h3 className="text-base font-semibold">Quick actions</h3>
                <Link to="/admin/users" className="block px-4 py-2 bg-blue-600 text-white rounded text-sm text-center">Manage Users</Link>
                <Link to="/admin/deposits" className="block px-4 py-2 bg-green-600 text-white rounded text-sm text-center">View Deposits</Link>
                <Link to="/admin/withdrawals" className="block px-4 py-2 bg-yellow-600 text-white rounded text-sm text-center">Process Withdrawals</Link>
              </div>
            </div>

            <div />
          </section>
        </main>

        <footer className="p-4 text-center text-sm text-gray-500 border-t bg-white">© {new Date().getFullYear()} EliteWorld Admin</footer>
      </div>
    </div>
  );
}

function StatCardSimple({ title, value, subtitle, icon }) {
  return (
    <div className="bg-white rounded-2xl shadow p-5 border border-gray-100 flex items-center gap-4">
      <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-slate-50 to-white flex items-center justify-center text-slate-700">{icon}</div>
      <div className="flex-1">
        <div className="text-xs text-gray-400">{title}</div>
        <div className="text-2xl font-semibold mt-1">{value === null ? <Skeleton /> : value}</div>
        {subtitle && <div className="text-xs text-gray-400 mt-1">{subtitle}</div>}
      </div>
    </div>
  );
}

function Skeleton() {
  return <div className="h-6 w-24 bg-gray-200 rounded animate-pulse" />;
}

function UsersIcon() {
  return (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M17 21v-2a4 4 0 0 0-3-3.87" />
      <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M7 21v-2a4 4 0 0 1 3-3.87" />
      <circle cx="12" cy="7" r="4" strokeWidth="1.5" />
    </svg>
  );
}

function WalletIcon() {
  return (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <rect x="2" y="6" width="20" height="12" rx="2" strokeWidth="1.5" />
      <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M16 12h.01" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M3 3v18h18" />
      <path strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" d="M7 14l3-4 4 5 5-8" />
    </svg>
  );
}

function StatusIcon({ status }) {
  const s = (status || "").toLowerCase();
  if (s === "active" || s === "ok") return <span className="text-green-600 font-semibold">●</span>;
  if (s === "error") return <span className="text-red-500 font-semibold">●</span>;
  return <span className="text-yellow-500 font-semibold">●</span>;
}
