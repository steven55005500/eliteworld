import React, { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";

export default function AdminLayout() {
  const LS_KEY = "admin_sidebar_open_v1";

  // desktop persistent open/collapse
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const v = localStorage.getItem(LS_KEY);
      return v === null ? true : v === "true";
    } catch {
      return true;
    }
  });

  // mobile drawer open
  const [mobileOpen, setMobileOpen] = useState(false);

  // isMobile (tracks window width) so we can decide overlay vs persistent
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, sidebarOpen ? "true" : "false");
    } catch {}
  }, [sidebarOpen]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Toggle: if mobile -> open/close mobile drawer; else toggle desktop collapse
  const handleToggle = () => {
    if (isMobile) {
      setMobileOpen((s) => !s);
    } else {
      setSidebarOpen((s) => !s);
    }
  };

  const handleCloseMobile = () => setMobileOpen(false);

  // drawerOpen determines whether the drawer (aside) is translated-in (for both mobile+desktop)
  const drawerOpen = isMobile ? mobileOpen : sidebarOpen;

  // content margin: only shift on md+ (desktop) according to desktop sidebar state
  const contentMarginClass = sidebarOpen ? "md:ml-64" : "md:ml-16";

  return (
    <div className="min-h-screen p-1 bg-gray-50 text-gray-900 flex">
      <Sidebar
        open={drawerOpen}
        onToggle={handleToggle}
        onClose={handleCloseMobile}
        showOverlay={isMobile && mobileOpen} // overlay only when mobile drawer is open
      />

      {/* Page Wrapper: apply md margin so content sits to the right of the sidebar on desktop */}
      <div className={`flex-1 w-full transition-all duration-200 ease-in-out ${contentMarginClass} ml-0`}>
        <main className="p-4 min-h-[calc(100vh-64px)]">
          <Outlet />
        </main>

        <footer className="p-4 text-center text-sm text-gray-500 border-t bg-white">
          © {new Date().getFullYear()} EliteWorld Admin
        </footer>
      </div>
    </div>
  );
}
