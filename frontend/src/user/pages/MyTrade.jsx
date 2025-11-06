import React, { useEffect, useState } from "react";
import axios from "axios";
import { ArrowLeft, TrendingUp } from "lucide-react";
import { useNavigate } from "react-router-dom";

export default function MyTrade() {
  const [trade, setTrade] = useState({
    tpAmount: 300, // Example: Trade Power Purchased
    dailyROI: 6.5, // Example: % based on TP amount
    totalProfit: 47.21, // %
    entryDate: "2025-11-01",
    status: "Active",
  });

  const token = localStorage.getItem("token");
  const navigate = useNavigate();
  const API_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

  useEffect(() => {
    const fetchTrade = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/trade/mytrade`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        // setTrade(res.data); // Uncomment when API ready
      } catch (error) {
        console.error("Error fetching trade data:", error);
      }
    };

    fetchTrade();
  }, [API_URL, token]);

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      {/* Header */}
      <div className="flex items-center mb-4">
        <button onClick={() => navigate(-1)} className="text-gray-700 mr-2">
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-xl font-semibold text-gray-800">My Trade Power</h1>
      </div>

      {/* Trade Info Card */}
      <div className="bg-white shadow-lg rounded-2xl p-5 mb-4">
        <div className="flex justify-between items-center mb-3">
          <p className="text-gray-500 text-sm">Trade Power Purchased</p>
          <p className="font-semibold text-gray-800">${trade.tpAmount}</p>
        </div>

        <div className="flex justify-between items-center mb-3">
          <p className="text-gray-500 text-sm">Daily ROI</p>
          <p className="font-semibold text-green-600">{trade.dailyROI}%</p>
        </div>

        <div className="flex justify-between items-center mb-3">
          <p className="text-gray-500 text-sm">Total Profit Earned</p>
          <p className="font-semibold text-green-600">
            +{trade.totalProfit.toFixed(2)}%
          </p>
        </div>

        <div className="flex justify-between items-center">
          <p className="text-gray-500 text-sm">Status</p>
          <span
            className={`px-3 py-1 rounded-full text-xs font-medium ${
              trade.status === "Active"
                ? "bg-green-100 text-green-700"
                : "bg-gray-200 text-gray-600"
            }`}
          >
            {trade.status}
          </span>
        </div>
      </div>

      {/* Chart Section (Visual Profit Growth) */}
      <div className="bg-white shadow-md rounded-2xl p-5">
        <div className="flex items-center mb-3">
          <TrendingUp className="text-blue-600 mr-2" />
          <h2 className="font-semibold text-gray-800">Trade Growth</h2>
        </div>
        <div className="relative h-4 bg-gray-200 rounded-full mt-3">
          <div
            className="absolute left-0 top-0 h-4 bg-green-500 rounded-full transition-all"
            style={{ width: `${trade.totalProfit}%` }}
          ></div>
        </div>
        <p className="text-right text-sm text-gray-500 mt-2">
          {trade.totalProfit.toFixed(2)}% Achieved
        </p>
      </div>

      {/* Optional: Deposit/Convert Section */}
      <div className="bg-white shadow-md rounded-2xl p-5 mt-4">
        <h3 className="font-semibold text-gray-800 mb-3">Convert / Top-up</h3>
        <p className="text-gray-500 text-sm mb-4">
          You can convert your deposit balance to Trade Power for higher ROI.
        </p>
        <button
          onClick={() => alert("Conversion feature coming soon!")}
          className="w-full bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700 transition-all"
        >
          Convert Now
        </button>
      </div>
    </div>
  );
}
