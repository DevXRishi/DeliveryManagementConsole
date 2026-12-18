import { Truck } from "@phosphor-icons/react";
import EmptyState from "../components/common/EmptyState.jsx";
import StatusBadge from "../components/common/StatusBadge.jsx";
import { useAuth } from "../context/authContext.js";
import { formatCoordinates } from "../utils/formatters.js";

export default function RiderPlaceholderPage() {
  const { user } = useAuth();
  const availabilityKey = user?.isOnline ? "online" : "offline";

  return (
    <div className="space-y-4">
      <div className="ops-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="space-y-1">
          <p className="text-sm font-bold text-text">{user?.name}</p>
          <p className="text-xs text-text-muted">
            Rider ID:{" "}
            <span className="tabular-data font-semibold text-text-secondary">
              #{user?.riderId}
            </span>{" "}
            · Coordinates:{" "}
            <span className="tabular-data font-semibold text-text-secondary">
              {formatCoordinates(user?.currentLatitude, user?.currentLongitude)}
            </span>
          </p>
        </div>

        <StatusBadge
          status={user?.isOnline === undefined ? "offline" : availabilityKey}
        />
      </div>

      <EmptyState
        icon={Truck}
        title="Rider Delivery Portal (Pending Phase 6)"
        description="Your assigned orders, live route progress, and online/offline availability controls will be connected in Phase 6."
      />
    </div>
  );
}
