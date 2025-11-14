// src/user/pages/Login.jsx
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../api/userAxios";

const Login = () => {
  const navigate = useNavigate();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrMsg("");
    setLoading(true);

    try {
      // clear previous session
      localStorage.removeItem("token");
      localStorage.removeItem("user");

      const { data } = await api.post("/auth/login", { userId, password });

      const token = data?.accessToken || data?.token;
      if (!token) throw new Error(data?.message || "No token received from server");

      localStorage.setItem("token", token);
      if (data?.user) localStorage.setItem("user", JSON.stringify(data.user));

      // navigate to protected route
      navigate("/dashboard");
    } catch (err) {
      console.error("Login failed:", err);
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
