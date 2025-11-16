import React from "react";
import { Link, useLocation } from "react-router-dom";

export default function Sidebar({ open, onToggle, onClose }) {
  const loc = useLocation();

  const links = [
    { to: "/admin", icon: "🏠", label: "Dashboard" },
    { to: "/admin/users", icon: "👥", label: "Users" },
    { to: "/admin/deposits", icon: "💳", label: "Deposits" },
    { to: "/admin/withdrawals", icon: "💸", label: "Withdrawals" },
    { to: "/admin/roi", icon: "📈", label: "ROI Control" },
    { to: "/admin/settings", icon: "⚙️", label: "Settings" },
  ];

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
            const active =
              loc.pathname === link.to || loc.pathname.startsWith(link.to + "/");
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
          </nav>
        </aside>
      </div>
    </>
  );
}
