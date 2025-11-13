// src/pages/Login.jsx
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api/axios";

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
      // Clear old session
      localStorage.removeItem("token");
      localStorage.removeItem("user");

      // Use axios instance baseURL; send relative path
      const { data } = await api.post("/auth/login", { userId, password });

      const token = data?.accessToken || data?.token;
      if (!token) throw new Error("No token received from server");

      // Save session (consider switching to HttpOnly cookie in future)
      localStorage.setItem("token", token);
      if (data?.user) localStorage.setItem("user", JSON.stringify(data.user));

      navigate("/dashboard");
    } catch (err) {
      console.error("Login failed:", err);

      const msg =
        err?.response?.data?.msg ||
        err?.response?.data?.message ||
        err?.message ||
        "Invalid User ID or Password";

      setErrMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100">
      <div className="bg-white p-6 rounded-lg shadow-lg w-80">
        <h2 className="text-xl font-bold text-center mb-4">User Login</h2>

        {errMsg && (
          <div className="text-red-600 text-sm mb-3 text-center" role="alert" aria-live="polite">
            {errMsg}
          </div>
        )}

        <form onSubmit={handleLogin}>
          <input
            type="text"
            placeholder="User ID"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="border p-2 w-full mb-3 rounded"
            required
          />

          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="border p-2 w-full mb-4 rounded"
            required
          />

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className={`w-full text-white py-2 rounded transition ${loading ? "bg-gray-400" : "bg-green-500 hover:bg-green-600"}`}
          >
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default Login;
