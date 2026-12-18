import { useRef, useState } from "react";
import Sidebar from "./Sidebar.jsx";
import Topbar from "./Topbar.jsx";

export default function AppShell({
  navItems,
  user,
  onSignOut = null,
  title,
  subtitle = "",
  workspaceLabel = "",
  liveStatus = null,
  actions = null,
  children,
}) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const mobileMenuButtonRef = useRef(null);

  return (
    <div className="min-h-screen bg-bg text-text">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-on-primary"
      >
        Skip to main content
      </a>

      <Sidebar
        navItems={navItems}
        user={user}
        onSignOut={onSignOut}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        returnFocusRef={mobileMenuButtonRef}
      />

      <div className="flex min-h-screen flex-col lg:pl-60">
        <Topbar
          title={title}
          subtitle={subtitle}
          workspaceLabel={workspaceLabel}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          menuButtonRef={mobileMenuButtonRef}
          liveStatus={liveStatus}
          actions={actions}
        />

        <main id="main-content" className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
