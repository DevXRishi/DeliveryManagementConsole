import { MapTrifold, Package, Storefront, Users } from "@phosphor-icons/react";
import EmptyState from "../components/common/EmptyState.jsx";
import { useAuth } from "../context/authContext.js";

const SECTION_META = {
  overview: {
    title: "Admin Console Authenticated",
    icon: Package,
    description:
      "Live KPI metrics, grouped orders, acceptance/cancellation actions, and store dispatch controls will be connected in Phase 4.",
  },
  map: {
    title: "Live Operations Map (Phase 5)",
    icon: MapTrifold,
    description:
      "Interactive Leaflet map with live server-persisted rider locations and assigned order legs will be implemented in Phase 5.",
  },
  orders: {
    title: "Orders Workspace (Phase 4)",
    icon: Package,
    description:
      "Order creation, status filtering, acceptance, cancellation, and status history drawer will be connected in Phase 4.",
  },
  riders: {
    title: "Riders Directory (Phase 4)",
    icon: Users,
    description:
      "Fleet rider list, active capacity counters, and availability controls will be connected in Phase 4.",
  },
  stores: {
    title: "Stores Directory (Phase 4)",
    icon: Storefront,
    description:
      "Store creation and Nagpur store listing will be connected in Phase 4.",
  },
};

export default function AdminPlaceholderPage({ section = "overview" }) {
  const { user } = useAuth();
  const meta = SECTION_META[section] || SECTION_META.overview;

  return (
    <div className="space-y-4">
      <div className="ops-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
        <div>
          <span className="font-semibold text-text">Verified Session: </span>
          <span className="text-text-secondary">
            {user?.name} ({user?.email})
          </span>
        </div>
        <span className="rounded-sm bg-primary-soft px-2 py-0.5 font-semibold uppercase tracking-wide text-primary-soft-text">
          Role: {user?.role}
        </span>
      </div>

      <EmptyState
        icon={meta.icon}
        title={meta.title}
        description={meta.description}
      />
    </div>
  );
}
