// src/api/userAxios.js
import axios from "axios";

/*
  Behavior:
  - If REACT_APP_API_URL provided at build, use it.
  - If NODE_ENV === "development", use http://localhost:5000
  - Else use production default.
*/
const PROD_API = "https://eliteworld-production.up.railway.app";
const rawEnv = (process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");

let API_BASE = "";
if (rawEnv) {
  API_BASE = rawEnv;
} else if (process.env.NODE_ENV === "development") {
  API_BASE = "http://localhost:5000";
} else {
  API_BASE = PROD_API;
}

API_BASE = API_BASE.replace(/\/+$/, "");
if (!/\/api(\/|$)/i.test(API_BASE)) {
  API_BASE = `${API_BASE}/api`;
}

console.log("[axios] API base URL:", API_BASE);

/* --- Axios instance --- */
const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true, // include cookies by default
});

// Use sessionToken fallback (in localStorage) for Authorization header
api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("sessionToken") || localStorage.getItem("token");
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

        // Use axios without baseURL to ensure cookie is sent to correct origin
        const refreshRes = await axios.post(refreshUrl, {}, { withCredentials: true });
        const newToken = refreshRes?.data?.accessToken || refreshRes?.data?.token;

        if (newToken) {
          localStorage.setItem("sessionToken", newToken);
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
      localStorage.removeItem("sessionToken");
      localStorage.removeItem("token");
      window.location.href = "/login";
    }

    return Promise.reject(err);
  }
);

export default api;
