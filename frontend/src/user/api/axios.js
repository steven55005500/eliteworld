// src/api/axios.js
import axios from "axios";

const raw = process.env.REACT_APP_API_URL || "http://localhost:5000";
// ensure no trailing slash
const cleaned = raw.replace(/\/+$/, "");
// decide if backend uses '/api' prefix — change DEFAULT_HAS_API_PREFIX to true if your backend uses /api
const DEFAULT_HAS_API_PREFIX = true;
const hasApiSegment = /\/api(\/|$)/i.test(cleaned);

export const API_BASE = hasApiSegment ? cleaned : (DEFAULT_HAS_API_PREFIX ? `${cleaned}/api` : cleaned);

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

// request interceptor attaches token
api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("token");
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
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
        const refreshRes = await axios.post(`${cleaned}${hasApiSegment ? "" : "/api"}/auth/refresh`, {}, { withCredentials: true });
        const newToken = refreshRes?.data?.accessToken;
        if (newToken) {
          localStorage.setItem("token", newToken);
          config.headers.Authorization = `Bearer ${newToken}`;
          return api(config);
        }
      } catch (e) {
        // ignore, will fall through to logout
      }
      localStorage.removeItem("token");
      window.location.href = "/login";
    }
    return Promise.reject(err);
  }
);

console.debug("API base URL:", API_BASE);
export default api;
