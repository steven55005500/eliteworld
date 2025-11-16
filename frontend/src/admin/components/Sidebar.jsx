import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";

function buildQueryPath(base, params = {}) {
  const keys = Object.keys(params).filter(
    (k) => params[k] !== undefined && params[k] !== ""
  );
  if (keys.length === 0) return base;
  const q = keys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    .join("&");
  return `${base}?${q}`;
}

export default function Sidebar({
  open = true,
  onToggle = () => {},
  onClose = () => {},
}) {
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

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={`fixed left-0 top-0 h-screen bg-white border-r shadow z-30 transition-all duration-200 ${
          open ? "w-64" : "w-16"
        } hidden md:flex flex-col`}
      >
        <div className="flex items-center gap-3 px-3 py-3 border-b">
          <div className="text-lg font-bold truncate">
            {open ? "EliteWorld Admin" : "EW"}
          </div>
        </div>

        <nav className="flex-1 px-2 py-4 space-y-1 text-sm overflow-auto">
          {links.map((link) => {
            const active = isActive(link.to);
            return (
              <Link
                key={link.to}
                to={link.to}
                onClick={onClose}
                className={`flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100 transition-colors ${
                  active ? "bg-gray-100 font-medium" : ""
                }`}
              >
                <span className="text-lg">{link.icon}</span>
                {open && <span className="truncate">{link.label}</span>}
              </Link>
            );
          })}

          {/* Deposits dropdown */}
          <div
            className={`flex items-center gap-3 px-3 py-2 rounded cursor-pointer ${
              depositsOpen ? "bg-gray-50" : ""
            }`}
            onClick={toggleDeposits}
          >
            <span className="text-lg">💳</span>
            {open ? (
              <div className="flex-1 flex justify-between">
                <span className="font-medium">Deposits</span>
                <span className="text-xs text-gray-500">
                  {depositsOpen ? "▾" : "▸"}
                </span>
              </div>
            ) : (
              <span>D</span>
            )}
          </div>

          {depositsOpen && (
            <div className="pl-8 pr-2 space-y-1">
              {depositsSub.map((s) => {
                const active = isActive(s.to);
                return (
                  <Link
                    key={s.to}
                    to={s.to}
                    onClick={onClose}
                    className={`block px-2 py-1 rounded hover:bg-gray-100 ${
                      active ? "bg-gray-100 font-medium" : ""
                    }`}
                  >
                    {s.label}
                  </Link>
                );
              })}
            </div>
          )}
        </nav>
      </aside>

      {/* Mobile overlay + drawer */}
      <div className="md:hidden">
        {/* Overlay */}
        <div
          className={`fixed inset-0 z-40 bg-black transition-opacity ${
            open
              ? "opacity-60 visible pointer-events-auto"
              : "opacity-0 invisible pointer-events-none"
          }`}
          onClick={() => {
            onClose();
            onToggle();
          }}
        />

        {/* Drawer */}
        <aside
          className={`fixed left-0 top-0 bottom-0 z-50 bg-white w-64 shadow transform transition-transform duration-200 ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center gap-3 px-4 py-4 border-b">
            <div className="text-lg font-bold">EliteWorld Admin</div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                onToggle();
              }}
              className="ml-auto px-2 py-1 rounded hover:bg-gray-100"
            >
              Close
            </button>
          </div>

          <nav className="p-4 space-y-3">
            <Link
              to="/admin/deposits/manual"
              onClick={onClose}
              className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded"
            >
              <span className="text-lg">➕</span>
              <span>Create manual deposit</span>
            </Link>

            {links.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={onClose}
                className="flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100"
              >
                <span className="text-lg">{link.icon}</span>
                <span>{link.label}</span>
              </Link>
            ))}

            <div>
              <div className="text-xs text-gray-500 uppercase px-2 mt-2">Deposits</div>

              {depositsSub.map((s) => (
                <Link
                  key={s.to}
                  to={s.to}
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100"
                >
                  <span>•</span>
                  <span>{s.label}</span>
                </Link>
              ))}
            </div>
          </nav>
        </aside>
      </div>
    </>
  );
}
