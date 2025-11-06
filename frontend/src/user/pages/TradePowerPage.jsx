// // src/pages/TradePowerPage.jsx
// import React, { useState } from "react";
// import { useOutletContext, NavLink } from "react-router-dom";
// import api from "../api/axios";
// import DashboardCard from "../components/DashboardCard";

// export default function TradePowerPage() {
//   const { user, setUser } = useOutletContext?.() || {};
//   const [exchangeAmount, setExchangeAmount] = useState("");
//   const [message, setMessage] = useState("");

//   const tradePower = user?.tradePower || 0;
//   const roiBalance = user?.roiBalance || 0;

//   const handleExchange = async () => {
//     if (!exchangeAmount || Number(exchangeAmount) <= 0) {
//       setMessage("Enter a valid amount");
//       return;
//     }
//     try {
//       const res = await api.post("/trade/exchange", {
//         amount: Number(exchangeAmount),
//       });
//       setMessage(res.data.message);
//       setUser((prev) => ({
//         ...prev,
//         totalEarned: res.data.updatedUser.totalEarned,
//         tradePower: res.data.updatedUser.tradePower,
//         roiBalance: res.data.updatedUser.roiBalance,
//       }));
//       setExchangeAmount("");
//     } catch (error) {
//       console.error("Exchange failed:", error);
//       setMessage(error.response?.data?.message || "Exchange failed");
//     }
//   };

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

//       {/* ✅ My Trade Power section */}
//       <div className="mt-6">
//         <DashboardCard
//           tradePower={tradePower}
//           roiBalance={roiBalance}
//           setExchangeAmount={setExchangeAmount}
//           handleExchange={handleExchange}
//           message={message}
//         />
//       </div>
//     </div>
//   );
// }
