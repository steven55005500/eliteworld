import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";
import Sidebar from "../components/Sidebar";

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
          err?.response?.data?.message ||
            err?.message ||
            "Failed to fetch admin stats"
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

  if (loading)
    return (
      <div className="flex items-center justify-center min-h-screen text-slate-600">
        Loading admin dashboard…
      </div>
    );

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      {/* Sidebar is fixed; content area margin adjusts with md:ml-64 (expanded) or md:ml-16 (collapsed) */}
      <Sidebar
        open={sidebarOpen}
        onToggle={() => setSidebarOpen((s) => !s)}
        onClose={() => setSidebarOpen(false)}
      />

      <div
        className={`transition-all duration-200 ease-in-out
          ${sidebarOpen ? "md:ml-64" : "md:ml-16"} ml-0`}
      >
        {/* Topbar */}
        <header className="flex items-center justify-between bg-white shadow-md px-4 py-3 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            {/* Toggle button (visible on md+ as well, to collapse/expand) */}
            <button
              onClick={() => setSidebarOpen((s) => !s)}
              className="p-2 rounded hover:bg-gray-100"
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            >
              {sidebarOpen ? "⬅" : "➡"}
            </button>

            <div className="text-2xl font-semibold">🛠️ Admin Panel</div>
          </div>

          <nav className="hidden md:flex items-center gap-4 text-sm">
            <Link to="/" className="hover:text-blue-600 font-medium">
              Dashboard
            </Link>
            <Link to="/admin/users" className="hover:text-blue-600 font-medium">
              Users
            </Link>
            <Link
              to="/admin/withdrawals"
              className="hover:text-blue-600 font-medium"
            >
              Withdrawals
            </Link>
            <Link to="/admin/roi" className="hover:text-blue-600 font-medium">
              ROI Control
            </Link>
            <Link
              to="/admin/settings"
              className="hover:text-blue-600 font-medium"
            >
              Settings
            </Link>
          </nav>
        </header>

        {/* Main */}
        <main className="p-6 min-h-[calc(100vh-64px)]">
          <section className="max-w-7xl mx-auto space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold">Overview</h1>
              <div className="flex items-center gap-3">
                {stats.lastUpdated && (
                  <div className="text-xs text-slate-500">
                    Last updated:&nbsp;
                    {new Date(stats.lastUpdated).toLocaleString()}
                  </div>
                )}
                <button
                  onClick={fetchStats}
                  className="px-3 py-1.5 rounded bg-slate-900 text-white text-sm hover:bg-slate-800"
                >
                  Refresh
                </button>
              </div>
            </div>

            {errMsg && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm p-3 rounded-lg">
                {errMsg}
              </div>
            )}

            {/* Stat cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <StatCard
                title="Total Users"
                value={stats.totalUsers}
                subtitle="Registered in system"
              />
              <StatCard
                title="Total Deposits"
                value={`${Number(stats.totalDeposits || 0).toFixed(2)} USDT`}
                subtitle="All confirmed deposits"
              />
              <StatCard
                title="Total ROI Paid"
                value={`${Number(stats.totalROI || 0).toFixed(4)} USDT`}
                subtitle="ROI distributed till date"
              />
              <StatCard
                title="System Status"
                value={stats.systemStatus}
                subtitle="Server health"
              />
            </div>

            {/* Two boxes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
              <div className="bg-white p-5 rounded-2xl shadow">
                <h2 className="text-lg font-semibold mb-3">Recent Activities</h2>
                <ul className="text-sm text-gray-600 space-y-2">
                  <li>• New user registered today</li>
                  <li>• Deposit of 50 USDT confirmed</li>
                  <li>• ROI settlement executed for 120 users</li>
                  <li>• System check completed — All good</li>
                </ul>
              </div>

              <div className="bg-white p-5 rounded-2xl shadow">
                <h2 className="text-lg font-semibold mb-3">Quick Actions</h2>
                <div className="flex flex-col sm:flex-row gap-3">
                  <Link
                    to="/admin/users"
                    className="px-4 py-2 rounded bg-blue-600 text-white text-sm"
                  >
                    Manage Users
                  </Link>
                  <Link
                    to="/admin/deposits"
                    className="px-4 py-2 rounded bg-green-600 text-white text-sm"
                  >
                    View Deposits
                  </Link>
                  <Link
                    to="/admin/withdrawals"
                    className="px-4 py-2 rounded bg-yellow-600 text-white text-sm"
                  >
                    Process Withdrawals
                  </Link>
                </div>
              </div>
            </div>
          </section>
        </main>

        {/* Footer */}
        <footer className="p-4 text-center text-sm text-gray-500 border-t bg-white">
          © {new Date().getFullYear()} EliteWorld Admin · All rights reserved
        </footer>
      </div>
    </div>
  );
}

function StatCard({ title, value, subtitle }) {
  return (
    <div className="bg-white rounded-2xl shadow p-5 border border-gray-100">
      <div className="text-gray-500 text-sm">{title}</div>
      <div className="text-3xl font-bold mt-1">{value}</div>
      {subtitle && <div className="text-xs text-gray-400 mt-1">{subtitle}</div>}
    </div>
  );
}
