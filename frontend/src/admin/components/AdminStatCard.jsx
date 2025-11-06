import React from "react";


export default function StatCard({ title, value, subtitle }) {
return (
<div className="card">
<div className="text-gray-500 text-sm">{title}</div>
<div className="text-3xl font-bold mt-1">{value}</div>
{subtitle && <div className="text-xs text-gray-400 mt-1">{subtitle}</div>}
</div>
);
}