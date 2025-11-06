// src/components/DashboardTabs.jsx
import React from "react";
import { NavLink } from "react-router-dom";

export default function DashboardTabs() {
  return (
    <div className="rounded-2xl bg-violet-50 p-2">
      <div className="grid grid-cols-2 rounded-xl bg-white p-1 shadow-inner">
        <NavLink
          to="/dashboard/trading"
          end
          className={({ isActive }) =>
            `rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors ${
              isActive ? "bg-violet-100 text-violet-900" : "text-slate-500 hover:text-slate-700"
            }`
          }
        >
          Ai Trading status
        </NavLink>

        <NavLink
          to="/dashboard/power"
          end
          className={({ isActive }) =>
            `rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors ${
              isActive ? "bg-violet-100 text-violet-900" : "text-slate-500 hover:text-slate-700"
            }`
          }
        >
          My Trade Power
        </NavLink>
      </div>
    </div>
  );
}
