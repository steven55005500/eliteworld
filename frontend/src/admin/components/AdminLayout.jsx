import React from "react";
import { Outlet } from "react-router-dom";
import AdminTopbar from "./AdminTopbar.jsx";
import AdminSidebar from "./AdminSidebar.jsx";


export default function AdminLayout(){
return (
<div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
<AdminTopbar />
<main className="flex flex-1">
<AdminSidebar />
<section className="flex-1 p-6">
<Outlet />
</section>
</main>
<footer className="p-4 text-center text-sm text-gray-500 border-t bg-white">© {new Date().getFullYear()} Admin</footer>
</div>
);
}