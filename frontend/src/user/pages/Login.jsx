// src/user/pages/Login.jsx
import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

const Login = () => {
  const navigate = useNavigate();
  const { login } = useAuth();

  useEffect(() => {
    // Create Telegram Script
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", "kaisehoaap_bot");
    script.setAttribute("data-size", "large");
    script.setAttribute("data-request-access", "write");

    // IMPORTANT
    script.setAttribute(
      "data-onauth",
      "onTelegramAuth(user)"
    );

    window.onTelegramAuth = async function (user) {
      try {
        const res = await fetch(
          "https://eliteinfinity.live/api/auth/telegram",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify(user),
          }
        );

        const data = await res.json();

        if (data.success && data.token) {
          login(data.user || {}, data.token);
          navigate("/dashboard");
        } else {
          alert("Telegram login failed");
        }
      } catch (err) {
        console.error("Telegram login error:", err);
      }
    };

    document.getElementById("telegram-button").appendChild(script);
  }, [login, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100">
      <div className="w-80 bg-white p-6 rounded-lg shadow text-center">
        <h2 className="font-bold text-xl mb-6">
          Login with Telegram
        </h2>

        <div id="telegram-button"></div>
      </div>
    </div>
  );
};

export default Login;
