// src/api/userAxios.js
import axios from "axios";

/*
  Logic:
  - If REACT_APP_API_URL exists → use it
  - Else in development → localhost
  - Else → same origin (production)
*/

const API_BASE =
  process.env.REACT_APP_API_URL ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:5000"
    : window.location.origin);

// ensure /api added
const BASE_URL = API_BASE.replace(/\/+$/, "") + "/api";

console.log("API BASE:", BASE_URL);

const api = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
});

// attach token automatically
api.interceptors.request.use((config) => {
  const token =
    localStorage.getItem("sessionToken") ||
    localStorage.getItem("token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export default api;
