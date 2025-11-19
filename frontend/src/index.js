// src/index.js
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

/* ------------------------------------------
   ✅ Sync token=? from URL → localStorage
   (Fix for Telegram Mobile WebView losing state)
------------------------------------------- */
(function syncTokenFromQuery() {
  try {
    const url = new URL(window.location.href);
    const urlToken = url.searchParams.get("token");

    if (urlToken) {
      // Save token so axios can send Authorization header
      localStorage.setItem("sessionToken", urlToken);
      localStorage.setItem("token", urlToken);

      // Remove token from URL (clean look)
      url.searchParams.delete("token");
      const cleanUrl =
        url.pathname +
        (url.search ? `?${url.searchParams.toString()}` : "") +
        url.hash;

      window.history.replaceState({}, "", cleanUrl);
    }
  } catch (e) {
    console.warn("syncTokenFromQuery failed:", e);
  }
})();

/* ------------------------------------------
   ⚡ App Render
------------------------------------------- */
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
