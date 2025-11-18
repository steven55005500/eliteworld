// src/App.jsx
import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth, AuthProvider } from "./context/AuthContext";

/* ------------ User pages ------------- */
import Login from "./user/pages/Login";
import Register from "./user/pages/Register";
import Dashboard from "./user/pages/Dashboard.jsx";
import Deposit from "./user/pages/Deposit";
import Withdraw from "./user/pages/Withdraw";
import Transactions from "./user/pages/Transactions";
import WithdrawalHistory from "./user/pages/IncomeHistory.jsx";
import TradingStatusPage from "./user/pages/TradingStatusPage";
import TradePowerPage from "./user/pages/TradePowerPage";
import ConnectTelegram from "./user/pages/ConnectTelegram";
import FriendsPage from "./user/pages/FriendsPage";
import Introduction from "./user/pages/Introduction";

/* ------------ Admin pages ------------ */
import AdminLayout from "./admin//components/AdminLayout"; // layout with Sidebar + topbar + Outlet
import AdminPanel from "./admin/pages/AdminPanel.jsx";
import AdminUsers from "./admin/pages/AdminUsers.jsx";
import AdminROI from "./admin/pages/AdminROI.jsx";
import AdminSettings from "./admin/pages/AdminSettings.jsx";
import AdminLogin from "./admin/pages/AdminLogin.jsx";
import AdminWithdrawals from "./admin/pages/AdminWithdrawals";
import AdminDeposits from "./admin/pages/Deposits.jsx";
import AdminManualDeposit from "./admin/pages/ManualDeposit.jsx";

/* ---------- Guards ---------- */
function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div style={{ padding: 24 }}>Loading...</div>;
  return user ? children : <Navigate to="/login" replace />;
}

// Admin guard uses admintoken presence (existing approach)
function RequireAdmin({ children }) {
  const hasAdmin = !!localStorage.getItem("admintoken");
  return hasAdmin ? children : <Navigate to="/admin/login" replace />;
}

// Public-only for user register (prevents showing register if already logged-in)
function PublicOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div style={{ padding: 24 }}>Loading...</div>;
  return user ? <Navigate to="/dashboard" replace /> : children;
}

// Wrapper to pass authenticated user into FriendsPage
function FriendsWrapper() {
  const { user } = useAuth();
  return <FriendsPage user={user} />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Default → Dashboard */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          {/* Auth / public */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />

          {/* Protected user routes */}
          <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
          <Route path="/deposit" element={<RequireAuth><Deposit /></RequireAuth>} />
          <Route path="/withdraw" element={<RequireAuth><Withdraw /></RequireAuth>} />
          <Route path="/transactions" element={<RequireAuth><Transactions /></RequireAuth>} />
          <Route path="/dashboard/trading" element={<RequireAuth><TradingStatusPage /></RequireAuth>} />
          <Route path="/dashboard/power" element={<RequireAuth><TradePowerPage /></RequireAuth>} />
          <Route path="/income-history" element={<RequireAuth><WithdrawalHistory /></RequireAuth>} />
          <Route path="/connect-telegram" element={<RequireAuth><ConnectTelegram /></RequireAuth>} />

          {/* Friends (referrals) */}
          <Route path="/friends" element={<RequireAuth><FriendsWrapper /></RequireAuth>} />

          {/* Introduction page */}
          <Route path="/introduction" element={<RequireAuth><Introduction /></RequireAuth>} />

          {/* Admin login (public to admins) */}
          <Route path="/admin/login" element={<AdminLogin />} />

          {/* Admin area: wrap with RequireAdmin + AdminLayout to keep Sidebar persistent */}
          <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
            {/* index -> admin dashboard */}
            <Route index element={<AdminPanel />} />

            {/* nested admin pages */}
            <Route path="users" element={<AdminUsers />} />
            <Route path="deposits" element={<AdminDeposits />} />
            <Route path="deposits/manual" element={<AdminManualDeposit />} />
            <Route path="withdrawals" element={<AdminWithdrawals />} />
            <Route path="roi" element={<AdminROI />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>

          {/* 404 */}
          <Route path="*" element={<div style={{ padding: 24 }}>Not Found</div>} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
