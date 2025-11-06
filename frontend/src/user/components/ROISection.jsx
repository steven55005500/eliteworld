import React from "react";

const ROISection = () => {
  return (
    <div className="relative mx-3 mt-4 rounded-2xl bg-white shadow-md overflow-hidden border border-violet-100">
      {/* 🔥 Hot Ribbon */}
      <div className="absolute top-0 right-0 bg-orange-500 text-white text-[10px] px-2 py-[2px] rounded-bl-md font-bold tracking-wider">
        HOT
      </div>

      {/* 🟣 Header */}
      <div className="text-center pt-3 pb-2">
        <h3 className="text-[15px] font-semibold text-[#5C3AFF]">
          Return on Investment in AiEarn
        </h3>
      </div>

      {/* 💰 ROI Table */}
      <table className="w-full text-sm border-separate border-spacing-y-1">
        <thead>
          <tr className="text-gray-500 text-[13px]">
            <th className="text-left px-4 py-1">TP purchased</th>
            <th className="text-right px-4 py-1">Daily Return</th>
          </tr>
        </thead>

        <tbody className="text-[13px] font-medium">
          <tr className="bg-gray-50">
            <td className="px-4 py-1.5 text-gray-700">≥ $0</td>
            <td className="px-4 py-1.5 text-green-600 text-right">5.5%</td>
          </tr>

          <tr className="bg-gray-50">
            <td className="px-4 py-1.5 text-gray-700">≥ $20</td>
            <td className="px-4 py-1.5 text-green-600 text-right">6%</td>
          </tr>

          <tr className="bg-gray-50">
            <td className="px-4 py-1.5 text-gray-700 flex items-center gap-1">
              ≥ $300 <span className="text-red-500 text-sm">🔥🔥🔥</span>
            </td>
            <td className="px-4 py-1.5 text-green-600 text-right">6.5%</td>
          </tr>

          <tr className="bg-gray-50">
            <td className="px-4 py-1.5 text-gray-700">≥ $3000–10000 🔥</td>
            <td className="px-4 py-1.5 text-green-600 text-right">7%</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};

export default ROISection;
