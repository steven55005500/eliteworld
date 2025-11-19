// src/context/AuthContext.jsx
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import axios from "axios";

const AuthContext = createContext();
export { AuthContext };

// Ensure axios sends cookies by default
axios.defaults.withCredentials = true;
axios.defaults.headers.common["Content-Type"] = "application/json";

/** Set Authorization header when using token fallback */
export function setAuthToken(token) {
  if (token) {
    axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common["Authorization"];
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user")) || null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem("sessionToken") || null);

  const fetchMeWithCookie = useCallback(async () => {
    try {
      const resp = await axios.get("/api/auth/me");
      if (resp?.status === 200 && resp?.data?.user) return { ok: true, user: resp.data.user };
      return { ok: false };
    } catch (e) {
      return { ok: false, error: e };
    }
  }, []);

  const fetchMeWithToken = useCallback(async (token) => {
    try {
      setAuthToken(token);
      const resp = await axios.get("/api/auth/me");
      if (resp?.status === 200 && resp?.data?.user) return { ok: true, user: resp.data.user };
      return { ok: false };
    } catch (e) {
      return { ok: false, error: e };
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        setLoading(true);

        // 1) Try cookie-based auth (preferred)
        const cookieResult = await fetchMeWithCookie();
        if (cookieResult.ok) {
          if (!mounted) return;
          setUser(cookieResult.user);
          // clear fallback token if any
          localStorage.removeItem("sessionToken");
          setSessionToken(null);
          setAuthToken(null);
          return;
        }

        // 2) Fallback: try sessionToken from localStorage
        const stored = localStorage.getItem("sessionToken");
        if (stored) {
          const tokenResult = await fetchMeWithToken(stored);
          if (tokenResult.ok) {
            if (!mounted) return;
            setUser(tokenResult.user);
            setSessionToken(stored);
            localStorage.setItem("user", JSON.stringify(tokenResult.user));
            localStorage.setItem("sessionToken", stored);
            return;
          } else {
            // invalid fallback token
            localStorage.removeItem("sessionToken");
            setSessionToken(null);
            setAuthToken(null);
          }
        }

        // 3) No valid session
        if (mounted) setUser(null);
      } catch (e) {
        console.error("Auth init error:", e);
        if (mounted) setUser(null);
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    return () => { mounted = false; };
  }, [fetchMeWithCookie, fetchMeWithToken]);

  const login = useCallback((userData, token) => {
    try {
      if (userData) localStorage.setItem("user", JSON.stringify(userData));
      if (token) {
        localStorage.setItem("sessionToken", token);
        setSessionToken(token);
        setAuthToken(token);
      }
    } catch (e) {
      console.warn("Auth login storage failed", e);
    }
    setUser(userData || null);
  }, []);

  const loginWithToken = useCallback(async (token) => {
    if (!token) return false;
    try {
      localStorage.setItem("sessionToken", token);
      setSessionToken(token);
      setAuthToken(token);
      const result = await fetchMeWithToken(token);
      if (result.ok) {
        setUser(result.user);
        localStorage.setItem("user", JSON.stringify(result.user));
        return true;
      } else {
        localStorage.removeItem("sessionToken");
        setSessionToken(null);
        setAuthToken(null);
        return false;
      }
    } catch (e) {
      console.error("loginWithToken error", e);
      return false;
    }
  }, [fetchMeWithToken]);

  const logout = useCallback(async () => {
    try {
      await axios.post("/api/auth/logout", {}, { withCredentials: true });
    } catch (e) {
      // ignore
    }
    setUser(null);
    setSessionToken(null);
    try {
      localStorage.removeItem("user");
      localStorage.removeItem("sessionToken");
    } catch (e) {}
    setAuthToken(null);
  }, []);

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      sessionToken,
      login,
      loginWithToken,
      logout,
      setAuthToken,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
export default AuthContext;
