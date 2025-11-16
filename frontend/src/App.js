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

/* ------------ Admin pages ------------ */
import AdminPanel from "./admin/pages/AdminPanel.jsx";
import AdminUsers from "./admin/pages/AdminUsers.jsx";
import AdminROI from "./admin/pages/AdminROI.jsx";
import AdminSettings from "./admin/pages/AdminSettings.jsx";
import AdminLogin from "./admin/pages/AdminLogin.jsx";
import AdminWithdrawals from "./admin/pages/AdminWithdrawals";
import AdminDeposits from "./admin/pages/Deposits.jsx"; // <- new deposits page

 import AdminManualDeposit from "./admin/pages/ManualDeposit.jsx";

/* then in admin routes */

/* ---------- Guards ---------- */
function RequireAuth({ children }) {
  const { user } = useAuth();
  return user ? children : <Navigate to="/login" replace />;
}

// Admin area is kept separate from user auth.
function RequireAdmin({ children }) {
  const hasAdmin = !!localStorage.getItem("admintoken");
  return hasAdmin ? children : <Navigate to="/admin/login" replace />;
}

// Public-only for user register (prevents showing register if already logged-in)
function PublicOnly({ children }) {
  const { user } = useAuth();
  return user ? <Navigate to="/dashboard" replace /> : children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Default → Dashboard */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          {/* NOTE: /login intentionally NOT wrapped with PublicOnly.
              The Login page itself controls whether to show the form or a "you're logged in" banner.
              This ensures typing /login in the address bar will always render the Login page. */}
          <Route path="/login" element={<Login />} />

          {/* Keep register as public-only (optional) */}
          <Route
            path="/register"
            element={
              <PublicOnly>
                <Register />
              </PublicOnly>
            }
          />

          {/* Protected user routes */}
          <Route
            path="/dashboard"
            element={
              <RequireAuth>
                <Dashboard />
              </RequireAuth>
            }
          />
          <Route
            path="/deposit"
            element={
              <RequireAuth>
                <Deposit />
              </RequireAuth>
            }
          />
          <Route
            path="/withdraw"
            element={
              <RequireAuth>
                <Withdraw />
              </RequireAuth>
            }
          />
          <Route
            path="/transactions"
            element={
              <RequireAuth>
                <Transactions />
              </RequireAuth>
            }
          />
          <Route
            path="/dashboard/trading"
            element={
              <RequireAuth>
                <TradingStatusPage />
              </RequireAuth>
            }
          />
          <Route
            path="/dashboard/power"
            element={
              <RequireAuth>
                <TradePowerPage />
              </RequireAuth>
            }
          />
          <Route
            path="/income-history"
            element={
              <RequireAuth>
                <WithdrawalHistory />
              </RequireAuth>
            }
          />

          {/* Admin */}
          <Route path="/admin/login" element={<AdminLogin />} />

          <Route
            path="/admin"
            element={
              <RequireAdmin>
                <AdminPanel />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/users"
            element={
              <RequireAdmin>
                <AdminUsers />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/deposits"
            element={
              <RequireAdmin>
                <AdminDeposits />
              </RequireAdmin>
            }
          />
 <Route path="/admin/deposits/manual" element={<RequireAdmin><AdminManualDeposit /></RequireAdmin>} />

          <Route
            path="/admin/withdrawals"
            element={
              <RequireAdmin>
                <AdminWithdrawals />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/roi"
            element={
              <RequireAdmin>
                <AdminROI />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <RequireAdmin>
                <AdminSettings />
              </RequireAdmin>
            }
          />

          {/* 404 */}
          <Route path="*" element={<div style={{ padding: 24 }}>Not Found</div>} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
