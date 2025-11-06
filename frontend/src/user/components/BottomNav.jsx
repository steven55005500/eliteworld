import React from "react";

const BottomNav = () => {
  return (
    <div className="fixed bottom-0 w-full bg-white shadow-inner flex justify-around py-2">
      <button className="flex flex-col items-center text-purple-600">
        <span className="text-lg">📊</span>
        <span className="text-xs">AiEarn</span>
      </button>
      <button className="flex flex-col items-center text-gray-500">
        <span className="text-lg">👥</span>
        <span className="text-xs">Friends</span>
      </button>
      <button className="flex flex-col items-center text-gray-500">
        <span className="text-lg">ℹ️</span>
        <span className="text-xs">Introduction</span>
      </button>
    </div>
  );
};

export default BottomNav;
