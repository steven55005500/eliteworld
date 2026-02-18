// src/context/AuthContext.jsx
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import axios from "axios";
import api from "../api/userAxios"; // use your configured axios instance (baseURL + withCredentials)

const AuthContext = createContext();
export { AuthContext };

// Ensure axios sends cookies by default for ad-hoc axios usage
 axios.defaults.headers.common["Content-Type"] = "application/json";
 
// Set Authorization header when using token fallback on both axios and api
export function setAuthToken(token) {
  if (token) {
    axios.defaults.headers.common["Authorization"] = `Bearer ${token}`;
    api.defaults.headers.common["Authorization"] = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common["Authorization"];
    delete api.defaults.headers.common["Authorization"];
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
      // api has baseURL set to your backend and withCredentials:true
      const resp = await api.get("/auth/me");
      if (resp?.status === 200 && resp?.data?.user) return { ok: true, user: resp.data.user };
      return { ok: false };
    } catch (e) {
      return { ok: false, error: e };
    }
  }, []);

  const fetchMeWithToken = useCallback(async (token) => {
    try {
      setAuthToken(token);
      const resp = await api.get("/auth/me");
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

      const stored = localStorage.getItem("sessionToken");

      if (!stored) {
        if (mounted) setUser(null);
        return;
      }

      setAuthToken(stored);

      const resp = await api.get("/auth/me");

      if (resp?.status === 200 && resp?.data?.user) {
        if (!mounted) return;
        setUser(resp.data.user);
        localStorage.setItem("user", JSON.stringify(resp.data.user));
      } else {
        throw new Error("Invalid token");
      }
    } catch (error) {
      console.log("Auth failed, clearing token");
      localStorage.removeItem("sessionToken");
      localStorage.removeItem("user");
      setAuthToken(null);
      if (mounted) setUser(null);
    } finally {
      if (mounted) setLoading(false);
    }
  })();

  return () => { mounted = false; };
}, []);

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
      // use api so cookie is cleared on backend domain
      await api.post("/auth/logout", {}, { withCredentials: true });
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
