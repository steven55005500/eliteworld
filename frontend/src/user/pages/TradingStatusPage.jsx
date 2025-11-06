// // src/pages/TradingStatusPage.jsx
// import React from "react";
// import { useOutletContext } from "react-router-dom";
// import ROISection from "../components/ROISection";
// import { NavLink } from "react-router-dom";

// export default function TradingStatusPage() {
//   const { user } = useOutletContext?.() || {};

//   const trades = [
//     {
//       pair: "COTI/USDT",
//       side: "Short",
//       lev: "11X",
//       time: "11-04 02:07 (UTC-5)",
//       entry: 0.02923,
//       latest: 0.02828,
//       pnl: "+40.71%",
//     },
//     {
//       pair: "RUNE/USDT",
//       side: "Short",
//       lev: "10X",
//       time: "11-04 00:30 (UTC-5)",
//       entry: 0.842,
//       latest: 0.7748,
//       pnl: "+86.80%",
//     },
//     {
//       pair: "LRC/USDT",
//       side: "Short",
//       lev: "11X",
//       time: "11-03 11:45 (UTC-5)",
//       entry: 0.06697,
//       latest: 0.06103,
//       pnl: "+116.80%",
//     },
//   ];

//   return (
//     <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white p-4 pb-20">
//       {/* ✅ Toggle Tabs Header */}
//       <div className="rounded-2xl bg-violet-50 p-2">
//         <div className="grid grid-cols-2 rounded-xl bg-white p-1 shadow-inner">
//           <NavLink
//             to="/dashboard/trading"
//             end
//             className={({ isActive }) =>
//               `rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors ${
//                 isActive
//                   ? "bg-violet-100 text-violet-900"
//                   : "text-slate-500 hover:text-slate-700"
//               }`
//             }
//           >
//             Ai Trading status
//           </NavLink>

//           <NavLink
//             to="/dashboard/power"
//             end
//             className={({ isActive }) =>
//               `rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors ${
//                 isActive
//                   ? "bg-violet-100 text-violet-900"
//                   : "text-slate-500 hover:text-slate-700"
//               }`
//             }
//           >
//             My Trade Power
//           </NavLink>
//         </div>
//       </div>

//       {/* ✅ ROI section */}
//       <div className="mt-4">
//         <ROISection />
//       </div>

//       {/* ✅ Ai Trading Status cards */}
//       <div className="mt-6 space-y-4">
//         {trades.map((t, i) => (
//           <div
//             key={i}
//             className="rounded-2xl border border-violet-100 bg-white p-4 shadow-sm"
//           >
//             <div className="flex items-center justify-between">
//               <div className="text-base font-semibold text-slate-800">
//                 {t.pair}
//               </div>
//               <div className="text-xs text-slate-500">{t.time}</div>
//             </div>

//             <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
//               <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
//                 {t.side}
//               </span>
//               <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
//                 {t.lev}
//               </span>
//             </div>

//             <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
//               <div>
//                 <div className="text-slate-400">Entry Price:</div>
//                 <div className="font-mono text-slate-800">{t.entry}</div>
//               </div>
//               <div>
//                 <div className="text-slate-400">Latest Price:</div>
//                 <div className="font-mono text-slate-800">{t.latest}</div>
//               </div>
//             </div>

//             <div className="mt-3 text-right text-lg font-extrabold text-green-600">
//               {t.pnl}
//             </div>
//           </div>
//         ))}
//       </div>
//     </div>
//   );
// }
