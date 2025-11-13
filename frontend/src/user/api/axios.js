// src/api/axios.js
import axios from "axios";

// ALWAYS use Railway backend in production or preview
const PROD_API = "https://eliteworld-production.up.railway.app";

// Get env variable
const rawEnv = (process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");

// Decide API_BASE:
// - If env var given, use it
// - If running on localhost (React dev mode) use local backend
// - Otherwise ALWAYS use Railway backend
let API_BASE = "";

if (rawEnv) {
  API_BASE = rawEnv;                    // frontend .env override
} else if (typeof window !== "undefined") {
  if (window.location.hostname === "localhost") {
    API_BASE = "http://localhost:5000/api";  // local dev
  } else {
    API_BASE = PROD_API;                     // ALWAYS use railway when deployed
  }
}

// Ensure API_BASE contains /api segment
if (!/\/api(\/|$)/i.test(API_BASE)) {
  API_BASE = API_BASE.replace(/\/+$/, "") + "/api";
}

console.debug("API base URL:", API_BASE);

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

// attach token if present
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

// refresh token handler
api.interceptors.response.use(
  (r) => r,
  async (err) => {
    const { config, response } = err;
    if (!response) return Promise.reject(err);

    if (response.status === 401 && !config._retry) {
      config._retry = true;

      try {
        const baseNoApi = API_BASE.replace(/\/api\/?$/, "");
        const refreshUrl = `${baseNoApi}/api/auth/refresh`;

        const refreshRes = await axios.post(refreshUrl, {}, { withCredentials: true });
        const newToken = refreshRes?.data?.accessToken;

        if (newToken) {
          localStorage.setItem("token", newToken);
          config.headers = {
            ...(config.headers || {}),
            Authorization: `Bearer ${newToken}`,
          };
          return api(config); // retry original
        }
      } catch (_) {}

      // logout if refresh fails
      localStorage.removeItem("token");
      window.location.href = "/login";
    }

    return Promise.reject(err);
  }
);

export default api;
