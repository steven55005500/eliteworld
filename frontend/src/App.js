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
import WithdrawalHistory from "./user/pages/WithdrawalHistory";
import TradingStatusPage from "./user/pages/TradingStatusPage";
import TradePowerPage from "./user/pages/TradePowerPage";

/* ------------ Admin pages ------------ */
import AdminPanel from "./admin/pages/AdminPanel.jsx";
// (Optional, if you created these)
import AdminUsers from "./admin/pages/AdminUsers.jsx";
import AdminROI from "./admin/pages/AdminROI.jsx";
import AdminSettings from "./admin/pages/AdminSettings.jsx";
// (Optional admin login page if you have it)
import AdminLogin from "./admin/pages/AdminLogin.jsx";
import AdminWithdrawals from "./admin/pages/AdminWithdrawals";

/* ---------- Guards ---------- */
function RequireAuth({ children }) {
  const { user } = useAuth();
  return user ? children : <Navigate to="/login" replace />;
}

// Admin area is kept separate from user auth.
// We only check for a token stored at localStorage.admintoken.
function RequireAdmin({ children }) {
  const hasAdmin = !!localStorage.getItem("admintoken");
  return hasAdmin ? children : <Navigate to="/admin/login" replace />;
}

// Public-only for user login/register (prevents showing login if already logged-in)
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

          {/* ✅ Public user routes */}
          <Route
            path="/login"
            element={
              <PublicOnly>
                <Login />
              </PublicOnly>
            }
          />
          <Route
            path="/register"
            element={
              <PublicOnly>
                <Register />
              </PublicOnly>
            }
          />

          {/* ✅ Protected user routes */}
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
            path="/withdraw-history"
            element={
              <RequireAuth>
                <WithdrawalHistory />
              </RequireAuth>
            }
          />

          {/* ✅ Admin routes (role-independent; only admintoken required) */}
          {/* If you have an admin login page, uncomment this: */}
           <Route path="/admin/login" element={<AdminLogin />} /> 

          <Route
            path="/admin"
            element={
              <RequireAdmin>
                <AdminPanel />
              </RequireAdmin>
            }
          />

          {/* Optional nested admin pages, if you created them */}
          <Route
            path="/admin/users"
            element={
              <RequireAdmin>
                <AdminUsers />
              </RequireAdmin>
            }
          />

                <Route path="/admin/withdrawals" element={
                  <RequireAdmin>
                    <AdminWithdrawals  />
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

          {/* 404 Fallback */}
          <Route path="*" element={<div style={{ padding: 24 }}>Not Found</div>} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
