// src/api/axios.js
import axios from "axios";

/*
  Behavior:
  - If REACT_APP_API_URL is set, use it.
  - If running on localhost/127.0.0.1 -> use local backend
  - Otherwise use Railway production URL
*/

// Production backend (no trailing /api)
const PROD_API = "https://eliteworld-production.up.railway.app";

// Env override (set in Vercel or .env.local)
const rawEnv = (process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");

// Decide API_BASE
let API_BASE = "";

if (rawEnv) {
  API_BASE = rawEnv;
} else if (typeof window !== "undefined") {
  const host = window.location.hostname || "";
  if (host === "localhost" || host === "127.0.0.1") {
    API_BASE = "http://localhost:5000/api";
  } else {
    API_BASE = PROD_API;
  }
}

// Ensure API_BASE contains /api segment
if (!/\/api(\/|$)/i.test(API_BASE)) {
  API_BASE = API_BASE.replace(/\/+$/, "") + "/api";
}

console.debug("API base URL:", API_BASE);

/* --- Axios instance --- */
const api = axios.create({
  baseURL: API_BASE,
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
    // Network error (no response) -> just reject
    if (!response) return Promise.reject(err);

    if (response.status === 401 && !config._retry) {
      config._retry = true;

      if (isRefreshing) {
        // queue the request until refresh completes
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
        // construct refresh URL robustly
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
          return api(config); // retry original
        } else {
          // no token in response -> treat as failed
          processQueue(new Error("No token in refresh response"));
        }
      } catch (refreshErr) {
        processQueue(refreshErr, null);
      }

      // if refresh failed: logout
      isRefreshing = false;
      localStorage.removeItem("token");
      window.location.href = "/login";
    }

    return Promise.reject(err);
  }
);

export default api;
