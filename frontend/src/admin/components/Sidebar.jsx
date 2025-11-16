import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";

export default function Sidebar({ open, onToggle, onClose }) {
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
    // deposits handled separately to show dropdown
    { to: "/admin/withdrawals", icon: "💸", label: "Withdrawals" },
    { to: "/admin/roi", icon: "📈", label: "ROI Control" },
    { to: "/admin/settings", icon: "⚙️", label: "Settings" },
  ];

  const depositsSub = [
    { to: "/admin/deposits", label: "All deposits" },
    { to: "/admin/deposits?status=pending", label: "Pending" },
    { to: "/admin/deposits?status=confirmed", label: "Confirmed" },
    { to: "/admin/deposits?method=manual", label: "Manual deposits" },
  ];

  const toggleDeposits = () => {
    const next = !depositsOpen;
    setDepositsOpen(next);
    try {
      localStorage.setItem("admin_deposits_menu_open", next ? "true" : "false");
    } catch {}
  };

  const isActive = (path) => {
    // basic check: match pathname and query prefix
    const locFull = loc.pathname + (loc.search || "");
    if (path.includes("?")) {
      return locFull.startsWith(path);
    }
    return loc.pathname === path || loc.pathname.startsWith(path + "/");
  };

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside
        className={`fixed left-0 top-0 h-screen bg-white border-r shadow z-30
          transition-all duration-200 ease-in-out
          ${open ? "w-64" : "w-16"} hidden md:flex flex-col`}
      >
        <div className="flex items-center gap-3 px-4 py-4 border-b">
          <div className="text-lg font-bold truncate">
            {open ? "EliteWorld Admin" : "EW"}
          </div>

          <button
            onClick={onToggle}
            className="ml-auto text-sm px-2 py-1 rounded hover:bg-gray-100"
            title={open ? "Collapse sidebar" : "Expand sidebar"}
          >
            {open ? "‹" : "›"}
          </button>
        </div>

        <nav className="flex-1 px-2 py-4 space-y-1 text-sm overflow-auto">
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
                <div className="text-lg">{link.icon}</div>
                {open && <div className="truncate">{link.label}</div>}
              </Link>
            );
          })}

          {/* Deposits dropdown header */}
          <div
            className={`flex items-center gap-3 px-3 py-2 rounded cursor-pointer select-none ${
              depositsOpen ? "bg-gray-50" : ""
            }`}
            onClick={toggleDeposits}
            title="Toggle deposits menu"
          >
            <div className="text-lg">💳</div>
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
            <div className="pl-8 pr-2 space-y-1">
              {depositsSub.map((s) => {
                const active = isActive(s.to);
                return (
                  <Link
                    key={s.to}
                    to={s.to}
                    className={`block text-sm px-2 py-1 rounded hover:bg-gray-100 transition-colors text-gray-700 ${
                      active ? "bg-gray-100 font-medium" : ""
                    }`}
                    onClick={onClose}
                    dangerouslySetInnerHTML={{ __html: s.label }} // plain text — kept for consistency
                  />
                );
              })}
            </div>
          )}
        </nav>

        <div className="p-3 border-t text-xs text-gray-500">
          <div>Quick: toggle with button</div>
        </div>
      </aside>

      {/* Mobile overlay + drawer */}
      <div className={`md:hidden`}>
        {/* overlay */}
        <div
          className={`fixed inset-0 z-40 transition-opacity ${
            open ? "opacity-60 visible" : "opacity-0 invisible"
          } bg-black`}
          onClick={onClose}
        />

        {/* drawer */}
        <aside
          className={`fixed left-0 top-0 bottom-0 z-50 bg-white shadow transform transition-transform duration-200
            ${open ? "translate-x-0" : "-translate-x-full"} w-64`}
        >
          <div className="flex items-center gap-3 px-4 py-4 border-b">
            <div className="text-lg font-bold">EliteWorld Admin</div>
            <button onClick={onClose} className="ml-auto px-2 py-1 rounded hover:bg-gray-100">
              Close
            </button>
          </div>

          <nav className="p-4 space-y-2">
            {/* basic links */}
            {links.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="flex items-center gap-3 px-3 py-2 rounded hover:bg-gray-100 transition-colors text-gray-700"
                onClick={onClose}
              >
                <div className="text-lg">{link.icon}</div>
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
