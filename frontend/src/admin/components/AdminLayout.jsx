// src/admin/AdminLayout.jsx
import React, { useState, useEffect } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";

export default function AdminLayout() {
  // Persist open state (desktop) in localStorage
  const LS_KEY = "admin_sidebar_open_v1";
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const v = localStorage.getItem(LS_KEY);
      return v === null ? true : v === "true";
    } catch {
      return true;
    }
  });

  // Mobile drawer state: when true the mobile drawer is visible
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, sidebarOpen ? "true" : "false");
    } catch {}
  }, [sidebarOpen]);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      {/* Sidebar: controlled by layout */}
      <Sidebar
        open={sidebarOpen || mobileOpen}            // open true shows drawer on mobile too
        onToggle={() => setSidebarOpen((s) => !s)}  // toggles persistent desktop collapsed state
        onClose={() => setMobileOpen(false)}        // called to close mobile drawer
      />

      {/* Topbar: keep small header with hamburger for mobile */}
      <div className={`transition-all duration-200 ease-in-out ${sidebarOpen ? "md:ml-64" : "md:ml-16"} ml-0`}>
        <header className="flex items-center justify-between bg-white shadow px-4 py-3 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            {/* Mobile hamburger */}
            <button
              onClick={() => setMobileOpen((s) => !s)}
              className="md:hidden p-2 rounded hover:bg-gray-100"
              aria-label="Open menu"
            >
              {/* simple hamburger icon (you can replace with heroicon) */}
              <span className="text-lg">☰</span>
            </button>

            <h1 className="text-lg font-semibold">Admin</h1>
          </div>

          <div className="text-sm text-slate-500">Welcome, Admin</div>
        </header>

        {/* Page content */}
        <main className="p-6 min-h-[calc(100vh-64px)]">
          <Outlet />
        </main>

        <footer className="p-4 text-center text-sm text-gray-500 border-t bg-white">
          © {new Date().getFullYear()} EliteWorld Admin
        </footer>
      </div>
    </div>
  );
}
