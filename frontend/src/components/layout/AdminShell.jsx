import {
  ChartBar,
  GridFour,
  MapTrifold,
  Package,
  Storefront,
  Users,
} from "@phosphor-icons/react";
import { useAuth } from "../../context/authContext.js";
import AppShell from "./AppShell.jsx";

const ADMIN_NAV_ITEMS = [
  { label: "Overview", to: "/admin", icon: GridFour, end: true },
  { label: "Live Map", to: "/admin/map", icon: MapTrifold },
  { label: "Orders", to: "/admin/orders", icon: Package },
  { label: "Riders", to: "/admin/riders", icon: Users },
  { label: "Stores", to: "/admin/stores", icon: Storefront },
  { label: "Reports", to: "/admin/reports", icon: ChartBar },
];

export default function AdminShell({
  title,
  subtitle = "",
  liveStatus = null,
  actions = null,
  children,
}) {
  const { user, logout } = useAuth();

  return (
    <AppShell
      navItems={ADMIN_NAV_ITEMS}
      user={user}
      onSignOut={logout}
      title={title}
      subtitle={subtitle}
      workspaceLabel="Admin Console"
      liveStatus={liveStatus}
      actions={actions}
    >
      {children}
    </AppShell>
  );
}
