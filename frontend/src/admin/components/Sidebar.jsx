import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";

/** Helper: build query path with params */
function buildQueryPath(base, params = {}) {
  const keys = Object.keys(params).filter((k) => params[k] !== undefined && params[k] !== "");
  if (keys.length === 0) return base;
  const q = keys.map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join("&");
  return `${base}?${q}`;
}

/**
 * Props:
 *  - open (bool)      : whether drawer is visible (translate-x-0)
 *  - onToggle()       : toggle handler (parent decides mobile vs desktop)
 *  - onClose()        : close mobile drawer
 *  - showOverlay(bool): whether to render the dark overlay (only for mobile)
 */
export default function Sidebar({ open = false, onToggle = () => {}, onClose = () => {}, showOverlay = false }) {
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
    return (
      current === path ||
      current.startsWith(path + (path.includes("?") ? "" : "/")) ||
      (path !== "/admin" && loc.pathname === path)
    );
  };

  /* Collapsed rail shown when sidebar is closed on md+ */
  const CollapsedRail = () => (
    <div className="fixed left-0 top-0 h-screen z-30 bg-white border-r hidden md:flex flex-col items-center py-4 w-16" aria-hidden>
      <div className="mb-4 text-sm font-bold">EW</div>

      <nav className="flex-1 space-y-2 mt-6">
        {links.map((l) => (
          <Link
            key={l.to}
            to={l.to}
            onClick={() => {
              try { onClose(); } catch {}
            }}
            className="block text-center px-2 py-2 hover:bg-gray-100 rounded"
            title={l.label}
          >
            <div className="text-lg">{l.icon}</div>
          </Link>
        ))}

        <button
          onClick={() => {
            try { onToggle(); } catch {}
          }}
          className="mt-auto mb-4 px-2 py-1 text-xs rounded bg-gray-100 hover:bg-gray-200"
          aria-label="Open sidebar"
        >
          ☰
        </button>

        <button
          onClick={() => {
            toggleDeposits();
          }}
          className="block w-full text-center px-2 py-2 hover:bg-gray-100 rounded mt-4"
          title="Deposits"
        >
          <div>💳</div>
        </button>
      </nav>
    </div>
  );

  return (
    <>
      {/* Persistent hamburger (always visible) */}
      <button
        aria-label="Toggle sidebar"
        onClick={(e) => {
          e.stopPropagation();
          try { onToggle(); } catch {}
        }}
        style={{ zIndex: 9999 }}
        className="fixed left-3 top-3 p-2 rounded bg-white shadow-md hover:bg-gray-100 focus:outline-none"
      >
        <span className="text-lg">☰</span>
      </button>

      {/* Overlay: only when showOverlay=true (mobile drawer open) */}
      <div
        className={`fixed inset-0 z-40 bg-black transition-opacity ${
          showOverlay ? "opacity-50 visible pointer-events-auto" : "opacity-0 invisible pointer-events-none"
        }`}
        onClick={() => {
          try { onClose(); } catch {}
        }}
        aria-hidden={!showOverlay}
      />

      {/* Drawer: translate in when open; on desktop it will also be translate in when sidebarOpen */}
      <aside
        className={`fixed left-0 top-0 bottom-0 z-50 bg-white shadow transform transition-transform duration-200
          ${open ? "translate-x-0 w-64" : "-translate-x-full md:-translate-x-full md:w-64"}`}
        role="navigation"
        aria-label="Admin sidebar"
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-4 border-b">
          <div className="text-lg font-bold">EliteWorld Admin</div>

          {/* Desktop collapse button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              try { onToggle(); } catch {}
            }}
            className="ml-auto hidden md:inline-flex items-center gap-2 px-3 py-1 rounded hover:bg-gray-100"
            title="Collapse sidebar"
          >
            <span className="text-sm">⇤</span>
            <span className="text-xs">Collapse</span>
          </button>

          {/* Mobile close button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              try { onClose(); } catch {}
            }}
            className="ml-auto md:hidden px-2 py-1 rounded hover:bg-gray-100"
            title="Close sidebar"
          >
            ✕
          </button>
        </div>

        {/* Quick action */}
        <nav className="p-4 space-y-3">
          <Link
            to="/admin/deposits/manual"
            onClick={() => {
              try { onClose(); } catch {}
            }}
            className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded"
          >
            <span className="text-lg">➕</span>
            <span>Create manual deposit</span>
          </Link>

          {/* Main links */}
          <div className="mt-2 space-y-1">
            {links.map((link) => {
              const active = isActive(link.to);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  onClick={() => {
                    try { onClose(); } catch {}
                  }}
                  className={`flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100 ${active ? "bg-gray-100 font-medium" : ""}`}
                >
                  <span className="text-lg">{link.icon}</span>
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </div>

          {/* Deposits dropdown */}
          <div className="mt-3">
            <button
              onClick={toggleDeposits}
              className="flex items-center justify-between w-full px-3 py-2 rounded hover:bg-gray-100"
              aria-expanded={depositsOpen}
            >
              <div className="flex items-center gap-3">
                <span className="text-lg">💳</span>
                <span>Deposits</span>
              </div>
              <div className="text-xs text-gray-500">{depositsOpen ? "▾" : "▸"}</div>
            </button>

            {depositsOpen && (
              <div className="pl-8 pr-2 mt-2 space-y-1">
                {depositsSub.map((s) => (
                  <Link
                    key={s.to}
                    to={s.to}
                    onClick={() => {
                      try { onClose(); } catch {}
                    }}
                    className="block px-2 py-1 rounded hover:bg-gray-100"
                  >
                    {s.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </nav>

        <div className="p-3 border-t text-xs text-gray-500">
          Tip: use the collapse button on desktop or the close button on mobile.
        </div>
      </aside>

      {/* Collapsed rail visible only when sidebar is closed on md+ */}
      {!open && <CollapsedRail />}
    </>
  );
}
