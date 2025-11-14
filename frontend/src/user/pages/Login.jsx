// src/user/pages/Login.jsx
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../api/userAxios"; // confirm this path matches your project

const Login = () => {
  const navigate = useNavigate();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  // Try to confirm session when backend uses cookie-only auth
  const confirmSessionThenNavigate = async () => {
    try {
      const res = await api.get("/auth/me");
      console.log("[login] /auth/me response:", res?.status, res?.data);
      if (res?.data?.user) {
        localStorage.setItem("user", JSON.stringify(res.data.user));
        navigate("/dashboard");
      } else {
        setErrMsg("Session check failed after login.");
      }
    } catch (e) {
      console.error("[login] session confirm failed:", e);
      setErrMsg("Could not confirm session after login.");
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrMsg("");
    setLoading(true);

    try {
      // clear previous
      localStorage.removeItem("token");
      localStorage.removeItem("user");

      const res = await api.post("/auth/login", { userId, password });
      console.log("[login] /auth/login response:", res?.status, res?.data, res?.headers);

      const data = res?.data || {};
      const token = data?.accessToken || data?.token || data?.access_token;

      if (token) {
        // token-based flow
        localStorage.setItem("token", token);
        if (data?.user) localStorage.setItem("user", JSON.stringify(data.user));
        navigate("/dashboard");
        return;
      }

      // if success true or 200 but no token -> maybe cookie-based flow
      if (data?.success === true || res.status === 200) {
        await confirmSessionThenNavigate();
        return;
      }

      // fallback: show server message
      const msg = data?.message || data?.msg || "Login failed (no token)";
      setErrMsg(msg);
    } catch (err) {
      console.error("[login] error:", err);
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.msg ||
        err?.message ||
        (err?.code === "ERR_NETWORK" ? "Network Error — cannot reach API" : "Invalid credentials");
      setErrMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <div className="w-80 bg-white p-6 rounded-lg shadow">
        <h2 className="text-center font-bold text-xl mb-4">User Login</h2>

        {errMsg && (
          <div className="mb-3 text-sm text-red-600 text-center" role="alert" aria-live="polite">
            {errMsg}
          </div>
        )}

        <form onSubmit={handleLogin}>
          <input
            name="userId"
            type="text"
            placeholder="User ID"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            required
            autoComplete="username"
            className="w-full mb-3 p-2 border rounded"
          />

          <input
            name="password"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="w-full mb-4 p-2 border rounded"
          />

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className={`w-full py-2 rounded text-white ${loading ? "bg-gray-400" : "bg-green-500 hover:bg-green-600"}`}
          >
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default Login;
