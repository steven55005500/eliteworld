// src/api/axiosAdmin.js
import axios from "axios";

/**
 * Admin Axios Instance
 * --------------------
 * Works with CRA (React App) using .env variable:
 *   REACT_APP_API_URL=http://localhost:5000
 * 
 * Base URL → http://localhost:5000/api/admin
 * Token → localStorage.admintoken
 */

const HOST_BASE = (
  process.env.REACT_APP_API_URL ||
  "http://localhost:5000"
).replace(/\/+$/, ""); // remove trailing slash

const ADMIN_BASE = `${HOST_BASE}/api/admin`;

const apiAdmin = axios.create({
  baseURL: ADMIN_BASE,
  timeout: 15000,
});

apiAdmin.interceptors.request.use((config) => {
  const token = localStorage.getItem("admintoken");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiAdmin.interceptors.response.use(
  (res) => res,
  (err) => {
    // Optional auto-logout on 401/403
    // if (err?.response?.status === 401 || err?.response?.status === 403) {
    //   localStorage.removeItem("admintoken");
    //   window.location.href = "/admin/login";
    // }
    return Promise.reject(err);
  }
);

export default apiAdmin;
