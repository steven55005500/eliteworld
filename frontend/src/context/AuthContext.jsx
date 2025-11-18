// src/context/AuthContext.js
import { createContext, useContext, useEffect, useState } from "react";
import axios from "axios";

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  // load whatever was stored, but we treat this as "tentative" until we validate
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user")) || null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem("token") || null);

  // important: loading = true while we verify token / fetch profile
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const storedToken = localStorage.getItem("token");
        if (!storedToken) {
          // no token => not logged in
          if (mounted) {
            setUser(null);
            setToken(null);
            setLoading(false);
          }
          return;
        }

        // set axios header (optimistic)
        axios.defaults.headers.common["Authorization"] = `Bearer ${storedToken}`;

        // Try to fetch profile from backend, if available.
        // If your backend does not have /api/auth/me, this request will fail quietly.
        try {
          const resp = await axios.get("/api/auth/me");
          if (mounted) {
            if (resp?.data?.user) {
              setUser(resp.data.user);
              setToken(storedToken);
            } else {
              // server didn't return user — clear token
              localStorage.removeItem("token");
              localStorage.removeItem("user");
              delete axios.defaults.headers.common["Authorization"];
              setUser(null);
              setToken(null);
            }
          }
        } catch (err) {
          // fallback: if /api/auth/me isn't available, keep stored user (if any)
          // but don't assume it's valid — still allow app to continue.
          // If you want stricter behaviour, clear token here.
          if (mounted) {
            const storedUser = (() => {
              try { return JSON.parse(localStorage.getItem("user")); } catch { return null; }
            })();
            setUser(storedUser || null);
            setToken(storedToken);
          }
        }
      } catch (e) {
        console.error("Auth init error:", e);
        if (mounted) {
          setUser(null);
          setToken(null);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    init();
    return () => { mounted = false; };
  }, []);

  const login = (userData, jwt) => {
    try {
      localStorage.setItem("user", JSON.stringify(userData));
      localStorage.setItem("token", jwt);
      axios.defaults.headers.common["Authorization"] = `Bearer ${jwt}`;
    } catch (e) {
      console.warn("Auth login storage failed", e);
    }
    setUser(userData);
    setToken(jwt);
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    try {
      localStorage.removeItem("user");
      localStorage.removeItem("token");
    } catch (e) {}
    delete axios.defaults.headers.common["Authorization"];
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

// hook
export const useAuth = () => useContext(AuthContext);
