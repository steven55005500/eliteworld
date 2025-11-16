import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";

function buildQueryPath(base, params = {}) {
  const keys = Object.keys(params).filter((k) => params[k] !== undefined && params[k] !== "");
  if (keys.length === 0) return base;
  const q = keys.map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join("&");
  return `${base}?${q}`;
}

export default function Sidebar({ open = true, onToggle = () => {}, onClose = () => {} }) {
  const loc = useLocation();
  const [depositsOpen, setDepositsOpen] = useState(() => {
    try {
      return localStorage.getItem("admin_deposits_menu_open") === "true";
    } catch {
      return true;
    }
  });

  const links = [
    { to: "/admin", icon: "🏠", label: "Dashboard" },
    { to: "/admin/users", icon: "👥", label: "Users" },
    { to: "/admin/withdrawals", icon: "💸", label: "Withdrawals" },
    { to: "/admin/roi", icon: "📈", label: "ROI Control" },
    { to: "/admin/settings", icon: "⚙️", label: "Settings" },
  ];

  const depositsSub = [
    { to: buildQueryPath("/admin/deposits", {}), label: "All deposits" },
    { to: buildQueryPath("/admin/deposits", { status: "pending" }), label: "Pending" },
    { to: buildQueryPath("/admin/deposits", { status: "confirmed" }), label: "Confirmed" },
    { to: buildQueryPath("/admin/deposits", { method: "manual" }), label: "Manual deposits" },
    // manual create moved to top-level button; still keep link for completeness
    { to: "/admin/deposits/manual", label: "Create manual deposit" },
  ];

  const toggleDeposits = () => {
    const next = !depositsOpen;
    setDepositsOpen(next);
    try {
      localStorage.setItem("admin_deposits_menu_open", next ? "true" : "false");
    } catch {}
  };

  const isActive = (path) => {
    const current = loc.pathname + (loc.search || "");
    return current === path || current.startsWith(path + (path.includes("?") ? "" : "/")) || (path !== "/admin" && loc.pathname === path);
  };

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside
        aria-label="Admin sidebar"
        className={`fixed left-0 top-0 h-screen bg-white border-r shadow z-30
          transition-all duration-200 ease-in-out
          ${open ? "w-64" : "w-16"} hidden md:flex flex-col`}
      >
        {/* Top area: brand + toggle + Create Manual Deposit button */}
        <div className="flex items-center gap-3 px-3 py-3 border-b">
          <div className="flex items-center gap-3">
            <div className="text-lg font-bold truncate">
              {open ? "EliteWorld Admin" : "EW"}
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {/* Create manual deposit top-level button */}
            <Link
              to="/admin/deposits/manual"
              onClick={onClose}
              className={`flex items-center gap-2 px-3 py-1.5 rounded text-sm font-medium focus:outline-none focus:ring
                ${open ? "bg-blue-600 text-white hover:bg-blue-500" : "bg-blue-600 text-white hover:bg-blue-500 w-10 h-8 justify-center"}`}
              aria-label="Create manual deposit"
              title="Create manual deposit"
            >
              <span className="text-lg">➕</span>
              {open && <span className="truncate">Create manual</span>}
            </Link>

            <button
              onClick={onToggle}
              className="ml-1 text-sm px-2 py-1 rounded hover:bg-gray-100 focus:outline-none focus:ring"
              title={open ? "Collapse sidebar" : "Expand sidebar"}
              aria-pressed={!!open}
            >
              {open ? "‹" : "›"}
            </button>
          </div>
        </div>

        <nav className="flex-1 px-2 py-4 space-y-1 text-sm overflow-auto" role="navigation" aria-label="Main">
          {links.map((link) => {
            const active = isActive(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100 transition-colors text-gray-700
                  ${active ? "bg-gray-100 font-medium" : ""}`}
                onClick={onClose}
              >
                <div className="text-lg" aria-hidden>
                  {link.icon}
                </div>
                {open && <div className="truncate">{link.label}</div>}
              </Link>
            );
          })}

          {/* Deposits dropdown header */}
          <div
            role="button"
            tabIndex={0}
            onKeyPress={(e) => { if (e.key === "Enter" || e.key === " ") toggleDeposits(); }}
            className={`flex items-center gap-3 px-3 py-2 rounded cursor-pointer select-none focus:outline-none focus:ring ${
              depositsOpen ? "bg-gray-50" : ""
            }`}
            onClick={toggleDeposits}
            title="Toggle deposits menu"
            aria-expanded={depositsOpen}
          >
            <div className="text-lg" aria-hidden>💳</div>
            {open ? (
              <div className="flex-1 flex items-center justify-between">
                <div className="truncate font-medium">Deposits</div>
                <div className="text-xs text-gray-500">{depositsOpen ? "▾" : "▸"}</div>
              </div>
            ) : (
              <div className="truncate">D</div>
            )}
          </div>

          {/* Deposits sublinks */}
          {depositsOpen && (
            <div className="pl-8 pr-2 space-y-1" aria-label="Deposits submenu">
              {depositsSub.map((s) => {
                const active = isActive(s.to);
                return (
                  <Link
                    key={s.to}
                    to={s.to}
                    className={`block text-sm px-2 py-1 rounded hover:bg-gray-100 transition-colors text-gray-700
                      ${active ? "bg-gray-100 font-medium" : ""}`}
                    onClick={onClose}
                  >
                    {s.label}
                  </Link>
                );
              })}
            </div>
          )}
        </nav>

        <div className="p-3 border-t text-xs text-gray-500">
          <div>Tip: toggle with button</div>
        </div>
      </aside>

      {/* Mobile overlay + drawer */}
      <div className={`md:hidden`}>
        {/* overlay */}
        <div
          className={`fixed inset-0 z-40 transition-opacity ${open ? "opacity-60 visible" : "opacity-0 invisible"} bg-black`}
          onClick={onClose}
        />

        {/* drawer */}
        <aside
          className={`fixed left-0 top-0 bottom-0 z-50 bg-white shadow transform transition-transform duration-200
            ${open ? "translate-x-0" : "-translate-x-full"} w-64`}
          aria-label="Mobile admin menu"
        >
          <div className="flex items-center gap-3 px-4 py-4 border-b">
            <div className="text-lg font-bold">EliteWorld Admin</div>
            <button onClick={onClose} className="ml-auto px-2 py-1 rounded hover:bg-gray-100 focus:outline-none focus:ring">
              Close
            </button>
          </div>

          <nav className="p-4 space-y-3">
            {/* Top-level create manual deposit button (mobile) */}
            <Link
              to="/admin/deposits/manual"
              onClick={onClose}
              className="flex items-center gap-2 px-3 py-2 rounded bg-blue-600 text-white text-sm font-medium hover:bg-blue-500"
            >
              <span className="text-lg">➕</span>
              <span>Create manual deposit</span>
            </Link>

            {/* basic links */}
            {links.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100 transition-colors text-gray-700"
                onClick={onClose}
              >
                <div className="text-lg" aria-hidden>{link.icon}</div>
                <div className="truncate">{link.label}</div>
              </Link>
            ))}

            {/* Deposits mobile section */}
            <div>
              <div className="text-xs text-gray-500 uppercase font-medium px-2 mt-2">Deposits</div>
              {depositsSub.map((s) => (
                <Link
                  key={s.to}
                  to={s.to}
                  className="flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100 transition-colors text-gray-700"
                  onClick={onClose}
                >
                  <div className="text-sm">•</div>
                  <div className="truncate text-sm">{s.label}</div>
                </Link>
              ))}
            </div>
          </nav>
        </aside>
      </div>
    </>
  );
}
