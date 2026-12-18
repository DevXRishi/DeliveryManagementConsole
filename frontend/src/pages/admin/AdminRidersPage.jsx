import { useCallback, useMemo, useState } from "react";
import { ArrowClockwise, Users } from "@phosphor-icons/react";
import { listRiders, updateRiderAvailability } from "../../api/ridersApi.js";
import ActionFeedbackBanner from "../../components/common/ActionFeedbackBanner.jsx";
import EmptyState from "../../components/common/EmptyState.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import KpiCard from "../../components/common/KpiCard.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import StatusBadge from "../../components/common/StatusBadge.jsx";
import AdminShell from "../../components/layout/AdminShell.jsx";
import { usePolling } from "../../hooks/usePolling.js";
import { ADMIN_OPERATIONS_EVENTS } from "../../realtime/socketManager.js";
import { formatCoordinates, formatDateTime } from "../../utils/formatters.js";

export default function AdminRidersPage() {
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [updatingRiderId, setUpdatingRiderId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const fetchRiders = useCallback((signal) => listRiders({ signal }), []);

  const { data, error, isLoading, isFetching, liveStatus, refresh } =
    usePolling(fetchRiders, {
      intervalMs: 2500,
      realtimeEvents: ADMIN_OPERATIONS_EVENTS,
    });

  const riders = useMemo(() => data ?? [], [data]);

  const summary = useMemo(() => {
    let onlineCount = 0;
    let totalActiveOrders = 0;
    let availableSlots = 0;

    for (const rider of riders) {
      if (rider.isOnline) {
        onlineCount += 1;
        if (rider.isActive) {
          availableSlots += Math.max(0, 2 - Number(rider.activeOrderCount || 0));
        }
      }
      totalActiveOrders += Number(rider.activeOrderCount || 0);
    }

    return {
      total: riders.length,
      online: onlineCount,
      offline: riders.length - onlineCount,
      totalActiveOrders,
      availableSlots,
    };
  }, [riders]);

  const filteredRiders = useMemo(() => {
    if (availabilityFilter === "online") {
      return riders.filter((r) => r.isOnline);
    }
    if (availabilityFilter === "offline") {
      return riders.filter((r) => !r.isOnline);
    }
    return riders;
  }, [riders, availabilityFilter]);

  async function handleToggleAvailability(rider) {
    setUpdatingRiderId(rider.riderId);
    setFeedback(null);
    try {
      const updated = await updateRiderAvailability(
        rider.riderId,
        !rider.isOnline
      );
      setFeedback({
        type: "success",
        message: `${updated.name} is now ${updated.isOnline ? "Online" : "Offline"}.`,
      });
      await refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err?.message || "Failed to update rider availability",
      });
    } finally {
      setUpdatingRiderId(null);
    }
  }

  const topbarActions = (
    <button
      type="button"
      onClick={() => refresh()}
      disabled={isFetching}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-60"
    >
      <ArrowClockwise
        size={14}
        weight="bold"
        className={isFetching ? "animate-spin" : ""}
        aria-hidden="true"
      />
      <span>Refresh</span>
    </button>
  );

  return (
    <AdminShell
      title="Riders & Fleet Load"
      subtitle="Monitor rider locations, active order capacity (max 2), and online availability"
      liveStatus={liveStatus}
      actions={topbarActions}
    >
      <ActionFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {error ? (
        <ErrorBanner
          title={
            data
              ? "Live refresh interrupted (showing last synced riders)"
              : "Failed to load riders"
          }
          message={error}
          onRetry={refresh}
        />
      ) : null}

      <section aria-label="Fleet capacity summary">
        {isLoading && !data ? (
          <LoadingSkeleton variant="cards" count={4} label="Loading fleet KPIs" />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Riders"
              value={summary.total}
              sublabel="Registered rider profiles"
              icon={Users}
              highlight="neutral"
            />
            <KpiCard
              label="Online Riders"
              value={summary.online}
              sublabel={`${summary.offline} currently offline`}
              highlight="success"
            />
            <KpiCard
              label="Active Orders"
              value={summary.totalActiveOrders}
              sublabel="Currently assigned or picked up"
              highlight="accent"
            />
            <KpiCard
              label="Open Capacity"
              value={summary.availableSlots}
              sublabel="Available assignment slots"
              highlight="primary"
            />
          </div>
        )}
      </section>

      <div
        role="group"
        aria-label="Filter riders by availability"
        className="flex flex-wrap gap-1.5"
      >
        {[
          { key: "all", label: `All (${summary.total})` },
          { key: "online", label: `Online (${summary.online})` },
          { key: "offline", label: `Offline (${summary.offline})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            aria-pressed={availabilityFilter === tab.key}
            onClick={() => setAvailabilityFilter(tab.key)}
            className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
              availabilityFilter === tab.key
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-surface text-text-secondary hover:bg-surface-muted hover:text-text"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {isLoading && !data ? (
        <LoadingSkeleton variant="table" count={5} label="Loading riders list" />
      ) : filteredRiders.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No matching riders"
          description="No rider profiles match the current availability filter."
        />
      ) : (
        <div className="ops-table-container">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                <th className="px-4 py-2.5">Rider</th>
                <th className="px-4 py-2.5">Account</th>
                <th className="px-4 py-2.5">Availability</th>
                <th className="px-4 py-2.5">Active Load</th>
                <th className="px-4 py-2.5">Coordinates</th>
                <th className="px-4 py-2.5">Last Updated</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRiders.map((rider) => {
                const isBusy = updatingRiderId === rider.riderId;
                return (
                  <tr key={rider.riderId} className="hover:bg-bg">
                    <td className="px-4 py-3 align-middle">
                      <p className="font-semibold text-text">
                        {rider.name}{" "}
                        <span className="tabular-data text-text-muted">
                          #{rider.riderId}
                        </span>
                      </p>
                      <p className="text-[11px] text-text-muted">{rider.email}</p>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <span
                        className={`inline-block rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${
                          rider.isActive
                            ? "border-border bg-bg text-text-secondary"
                            : "border-status-cancelled-border bg-status-cancelled-bg text-status-cancelled-text"
                        }`}
                      >
                        {rider.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <StatusBadge
                        status={rider.isOnline ? "online" : "offline"}
                        compact
                      />
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <span className="tabular-data font-semibold text-text">
                        {rider.activeOrderCount} / 2
                      </span>
                    </td>
                    <td className="tabular-data px-4 py-3 align-middle text-text-secondary">
                      {formatCoordinates(
                        rider.currentLatitude,
                        rider.currentLongitude
                      )}
                    </td>
                    <td className="tabular-data px-4 py-3 align-middle text-text-muted">
                      {formatDateTime(rider.updatedAt)}
                    </td>
                    <td className="px-4 py-3 text-right align-middle">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleAvailability(rider)}
                        className="inline-flex min-h-8 items-center rounded border border-border-strong bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-50"
                      >
                        {isBusy
                          ? "Updating..."
                          : rider.isOnline
                            ? "Set Offline"
                            : "Set Online"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
