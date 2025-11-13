// src/api/axios.js
import axios from "axios";

const rawEnv = (process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");

// Decide API_BASE:
// - If env var provided, use it.
// - If running in browser and hostname is localhost => use local backend.
// - Else, in deployed frontend assume backend is same origin under /api.
let API_BASE = "";
if (rawEnv) {
  API_BASE = rawEnv;
} else if (typeof window !== "undefined") {
  if (window.location.hostname === "localhost") {
    API_BASE = "http://localhost:5000/api";
  } else {
    API_BASE = `${window.location.protocol}//${window.location.host}/api`;
  }
}
// Ensure API_BASE contains /api segment
if (!/\/api(\/|$)/i.test(API_BASE)) API_BASE = API_BASE.replace(/\/+$/, "") + "/api";

console.debug("API base URL:", API_BASE);

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

// attach token if present
api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("token");
  if (token) cfg.headers = { ...(cfg.headers || {}), Authorization: `Bearer ${token}` };
  return cfg;
});

// response interceptor: try refresh on 401 once
api.interceptors.response.use(
  (r) => r,
  async (err) => {
    const { config, response } = err;
    if (!response) return Promise.reject(err);
    if (response.status === 401 && !config._retry) {
      config._retry = true;
      try {
        // compute refresh URL relative to API_BASE
        const baseNoApi = API_BASE.replace(/\/api\/?$/, "");
        const refreshUrl = `${baseNoApi}/api/auth/refresh`;
        const refreshRes = await axios.post(refreshUrl, {}, { withCredentials: true });
        const newToken = refreshRes?.data?.accessToken;
        if (newToken) {
          localStorage.setItem("token", newToken);
          config.headers = { ...(config.headers || {}), Authorization: `Bearer ${newToken}` };
          return api(config);
        }
      } catch (e) {
        // ignore and fall through to logout
      }
      localStorage.removeItem("token");
      window.location.href = "/login";
    }
    return Promise.reject(err);
  }
);

export default api;


