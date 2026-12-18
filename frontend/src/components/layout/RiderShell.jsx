import { Truck } from "@phosphor-icons/react";
import { useAuth } from "../../context/authContext.js";
import AppShell from "./AppShell.jsx";

const RIDER_NAV_ITEMS = [
  { label: "My Deliveries", to: "/rider", icon: Truck, end: true },
];

export default function RiderShell({
  title = "My Deliveries",
  subtitle = "Assigned deliveries, live route stage, and availability",
  liveStatus = null,
  actions = null,
  children,
}) {
  const { user, logout } = useAuth();

  return (
    <AppShell
      navItems={RIDER_NAV_ITEMS}
      user={user}
      onSignOut={logout}
      title={title}
      subtitle={subtitle}
      workspaceLabel="Rider Portal"
      liveStatus={liveStatus}
      actions={actions}
    >
      {children}
    </AppShell>
  );
}
