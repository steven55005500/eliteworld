import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin"; // uses REACT_APP_API_URL + /api/admin

export default function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("admin@example.com");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      // Backend endpoint: POST /api/admin/login
      const { data } = await apiAdmin.post("/login", { email, password });
      const token = data?.token || data?.accessToken; // accept common shapes
      if (!token) throw new Error("Invalid login response");
      localStorage.setItem("admintoken", token);
      navigate("/admin", { replace: true });
    } catch (e) {
      setErr(e?.response?.data?.message || e?.message || "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center bg-gray-50 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 border rounded-2xl p-6 bg-white shadow"
      >
        <div>
          <h1 className="text-2xl font-semibold">Admin Login</h1>
          <p className="text-sm text-slate-600">Sign in to Admin Panel</p>
        </div>

        {err && (
          <div className="text-red-700 text-sm bg-red-50 border border-red-200 rounded px-3 py-2">
            {err}
          </div>
        )}

        <label className="block text-sm">
          <span className="text-slate-700">Email</span>
          <input
            className="mt-1 border rounded w-full px-3 py-2"
            placeholder="admin@example.com"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
          />
        </label>

        <label className="block text-sm">
          <span className="text-slate-700">Password</span>
          <div className="mt-1 relative">
            <input
              className="border rounded w-full px-3 py-2 pr-20"
              placeholder="••••••••"
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-1 border rounded"
            >
              {show ? "Hide" : "Show"}
            </button>
          </div>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-slate-900 text-white rounded px-4 py-2 disabled:opacity-50"
        >
          {loading ? "Signing in…" : "Sign In"}
        </button>

        <div className="text-xs text-slate-500">
          <Link to="/" className="hover:underline">← Back to site</Link>
        </div>
      </form>
    </div>
  );
}
