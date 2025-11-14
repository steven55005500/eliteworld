// src/user/api/axios.js
import axios from "axios";

/*
  Behavior (explicit):
  - If REACT_APP_API_URL is set at build time, use it.
  - Else: if NODE_ENV === "development" -> use local backend (http://localhost:5000).
  - Otherwise -> use production Railway URL.
*/

// Production backend (no trailing /api)
const PROD_API = "https://eliteworld-production.up.railway.app";

// Env override (may be empty string)
const rawEnv = (process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");

// Decide base using NODE_ENV to avoid accidental localhost in prod builds
let API_BASE = "";

if (rawEnv) {
  // honor explicit override (useful for staging)
  API_BASE = rawEnv;
} else if (process.env.NODE_ENV === "development") {
  // safe default for local dev builds
  API_BASE = "http://localhost:5000";
} else {
  // production default
  API_BASE = PROD_API;
}

// Ensure API_BASE contains /api segment exactly once
API_BASE = API_BASE.replace(/\/+$/, "");
if (!/\/api(\/|$)/i.test(API_BASE)) {
  API_BASE = `${API_BASE}/api`;
}

console.log("[axios] API base URL:", API_BASE); // visible in browser console

/* --- Axios instance --- */
const api = axios.create({
  baseURL: API_BASE,
  // NOTE: set withCredentials true only if your backend expects cookies + CORS is configured accordingly
  withCredentials: true,
});

// Attach token if present
api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("token");
  if (token) {
    cfg.headers = {
      ...(cfg.headers || {}),
      Authorization: `Bearer ${token}`,
    };
  }
  return cfg;
});

/* --- Refresh guard to avoid multiple simultaneous refresh calls --- */
let isRefreshing = false;
let refreshQueue = [];

function processQueue(error, token = null) {
  refreshQueue.forEach((p) => {
    if (error) p.reject(error);
    else p.resolve(token);
  });
  refreshQueue = [];
}

/* --- Response interceptor with refresh --- */
api.interceptors.response.use(
  (r) => r,
  async (err) => {
    const { config, response } = err;
    if (!response) return Promise.reject(err);

    if (response.status === 401 && !config._retry) {
      config._retry = true;

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          refreshQueue.push({
            resolve: (token) => {
              config.headers = { ...(config.headers || {}), Authorization: `Bearer ${token}` };
              resolve(api(config));
            },
            reject,
          });
        });
      }

      isRefreshing = true;

      try {
        const baseNoApi = API_BASE.replace(/\/api\/?$/, "");
        const refreshUrl = `${baseNoApi}/api/auth/refresh`;

        const refreshRes = await axios.post(refreshUrl, {}, { withCredentials: true });
        const newToken = refreshRes?.data?.accessToken || refreshRes?.data?.token;

        if (newToken) {
          localStorage.setItem("token", newToken);
          config.headers = {
            ...(config.headers || {}),
            Authorization: `Bearer ${newToken}`,
          };

          processQueue(null, newToken);
          isRefreshing = false;
          return api(config);
        } else {
          processQueue(new Error("No token in refresh response"));
        }
      } catch (refreshErr) {
        processQueue(refreshErr, null);
      }

      isRefreshing = false;
      localStorage.removeItem("token");
      window.location.href = "/login";
    }

    return Promise.reject(err);
  }
);

export default api;
