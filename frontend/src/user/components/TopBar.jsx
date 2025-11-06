import React from "react";
import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import bnbLogo from "../assets/usdt.png";
import telegramLogo from "../assets/telegram.png";

const TopBar = ({
  // main source of truth from backend:
  earnedTotal = 0,

  // optional breakdown (display-only):
  dailyEarn = 0,
  directIncome = 0,
  levelIncome = 0,
}) => {
  const navigate = useNavigate();

  const total = Number(earnedTotal) || 0;
  const d = Number(dailyEarn) || 0;
  const dir = Number(directIncome) || 0;
  const lev = Number(levelIncome) || 0;

  const handleWithdrawClick = () => {
    navigate("/withdraw", { state: { amount: total } });
  };

  return (
    <div className="flex items-center justify-between bg-[#f6f6f8] px-3 py-2 mx-2 mt-2 rounded-xl shadow-sm border border-gray-100">
      {/* You Earned (single pool) */}
      <div className="flex items-center gap-1 text-[13px] sm:text-sm font-medium text-gray-700">
        <span>You Earned:</span>
        <span className="flex items-center gap-1 text-green-600 font-semibold text-[14px]">
          {total.toFixed(2)}
          <img src={bnbLogo} alt="USDT" className="w-3.5 h-3.5" />
        </span>
      </div>

      {/* Right: Withdraw + Support */}
      <div className="flex items-center gap-3">
        {/* optional mini badges for breakdown */}
        <div className="hidden sm:flex items-center gap-2 mr-2 text-[11px]">
          <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">
            ROI/day: {d.toFixed(2)}
          </span>
          <span className="bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full">
            Direct: {dir.toFixed(2)}
          </span>
          <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full">
            Level: {lev.toFixed(2)}
          </span>
        </div>

        <button
          onClick={handleWithdrawClick}
          className="flex items-center gap-1 bg-[#FF9F00] hover:bg-[#ffae1f] text-white px-3 py-[4px] rounded-lg text-[13px] font-semibold transition-all"
        >
          Withdraw <ArrowRight size={14} />
        </button>

        <a
          href="https://t.me/EliteWorldSupport"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-[#0077ff] text-[13px] font-semibold hover:text-[#005dd1] transition-all"
        >
          <img src={telegramLogo} alt="Telegram" className="w-3.5 h-3.5" />
          Support
        </a>
      </div>
    </div>
  );
};

export default TopBar;
