import React from "react";

const BottomNav = ({ active = "dashboard" }) => {
  const items = [
    { key: "dashboard", label: "AiEarn", emoji: "📊", href: "/dashboard" },
    { key: "friends", label: "Friends", emoji: "👥", href: "/friends" },
    { key: "introduction", label: "Introduction", emoji: "ℹ️", href: "/introduction" },
  ];

  return (
    <div className="fixed bottom-0 w-full bg-white shadow-inner flex justify-around py-2 z-50">
      {items.map((it) => (
        <a
          key={it.key}
          href={it.href}
          className={`flex flex-col items-center ${
            active === it.key ? "text-purple-600" : "text-gray-500"
          }`}
        >
          <span className="text-lg">{it.emoji}</span>
          <span className="text-xs">{it.label}</span>
        </a>
      ))}
    </div>
  );
};

export default BottomNav;
