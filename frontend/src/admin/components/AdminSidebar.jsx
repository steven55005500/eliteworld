import React from "react";
import { NavLink } from "react-router-dom";


export default function Sidebar() {
const link = ({ isActive }) =>
`block px-3 py-2 rounded-lg ${isActive ? "bg-blue-600 text-white" : "hover:bg-blue-50 hover:text-blue-600"}`;
return (
<aside className="hidden md:block w-64 bg-white border-r">
<div className="p-4 text-lg font-semibold border-b">Navigation</div>
<ul className="p-4 space-y-2 text-sm">
<li><NavLink to="/" className={link} end>Dashboard</NavLink></li>
<li><NavLink to="/users" className={link}>Manage Users</NavLink></li>
<li><NavLink to="/roi" className={link}>ROI Management</NavLink></li>
<li><NavLink to="/settings" className={link}>Settings</NavLink></li>
</ul>
</aside>
);
}