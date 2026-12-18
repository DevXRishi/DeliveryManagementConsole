import { memo } from "react";
import { ArrowSquareOut, MapPin, Package, Users } from "@phosphor-icons/react";
import EmptyState from "../common/EmptyState.jsx";
import StatusBadge from "../common/StatusBadge.jsx";
import {
  formatCoordinates,
  formatCurrency,
  formatTime,
} from "../../utils/formatters.js";
import { hasValidCoordinates } from "../../utils/mapHelpers.js";

const FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "online", label: "Online" },
  { id: "active", label: "En Route" },
];

const RiderInspectorPanel = memo(function RiderInspectorPanel({
  riders = [],
  allRiderCount = 0,
  filterMode = "all",
  onFilterChange,
  selectedRider = null,
  selectedRiderActiveOrders = [],
  updatingRiderId = null,
  onSelectRider,
  onToggleAvailability,
  onInspectOrder,
}) {
  const selectedHasCoords = selectedRider
    ? hasValidCoordinates(
        selectedRider.currentLatitude,
        selectedRider.currentLongitude
      )
    : false;

  return (
    <aside
      aria-label="Fleet and rider inspector"
      className="flex flex-col gap-4"
    >
      <section className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-text">Fleet Riders</h2>
            <p className="tabular-data text-xs text-text-muted">
              Showing {riders.length} of {allRiderCount}
            </p>
          </div>

          <div
            className="inline-flex rounded-md border border-border bg-surface-muted p-0.5"
            role="group"
            aria-label="Filter riders"
          >
            {FILTER_OPTIONS.map((option) => {
              const active = filterMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onFilterChange(option.id)}
                  className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-surface text-text shadow-xs"
                      : "text-text-secondary hover:text-text"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="max-h-60 divide-y divide-border overflow-y-auto">
          {riders.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Users}
                title="No riders match this filter"
                description="Switch filters to inspect offline or idle riders."
              />
            </div>
          ) : (
            riders.map((rider) => {
              const isSelected = selectedRider?.riderId === rider.riderId;
              const hasCoords = hasValidCoordinates(
                rider.currentLatitude,
                rider.currentLongitude
              );

              return (
                <button
                  key={rider.riderId}
                  type="button"
                  onClick={() => onSelectRider(rider.riderId)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                    isSelected
                      ? "bg-primary-soft/60"
                      : "hover:bg-surface-muted/70"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          rider.isOnline
                            ? rider.activeOrderCount > 0
                              ? "bg-accent"
                              : "bg-online"
                            : "bg-offline"
                        }`}
                        aria-hidden="true"
                      />
                      <p className="truncate text-sm font-semibold text-text">
                        {rider.name}
                      </p>
                    </div>
                    <p className="tabular-data mt-0.5 truncate pl-4 text-[11px] text-text-muted">
                      {hasCoords
                        ? formatCoordinates(
                            rider.currentLatitude,
                            rider.currentLongitude
                          )
                        : "Coordinates pending"}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="tabular-data text-xs font-semibold text-text">
                      {rider.activeOrderCount}/2
                    </p>
                    <p className="tabular-data text-[11px] text-text-muted">
                      {formatTime(rider.updatedAt)}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-surface p-4 shadow-xs">
        {!selectedRider ? (
          <EmptyState
            icon={MapPin}
            title="Select a rider"
            description="Choose a rider from the fleet list or click a rider marker on the map to inspect coordinates and active delivery legs."
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-text">
                    {selectedRider.name}
                  </h3>
                  <StatusBadge
                    status={selectedRider.isOnline ? "online" : "offline"}
                    compact
                  />
                  {!selectedRider.isActive ? (
                    <span className="rounded-sm border border-status-cancelled-border bg-status-cancelled-bg px-1.5 py-0.5 text-[11px] font-semibold text-status-cancelled-text">
                      Inactive
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-text-muted">
                  {selectedRider.email}
                </p>
              </div>

              <button
                type="button"
                disabled={updatingRiderId === selectedRider.riderId}
                onClick={() => onToggleAvailability(selectedRider)}
                className="inline-flex min-h-8 items-center rounded-md border border-border-strong bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-60"
              >
                {updatingRiderId === selectedRider.riderId
                  ? "Updating..."
                  : selectedRider.isOnline
                    ? "Set Offline"
                    : "Set Online"}
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-md border border-border bg-surface-muted/50 p-3 text-xs">
              <div>
                <dt className="text-[11px] font-medium text-text-muted">
                  Active Load
                </dt>
                <dd className="tabular-data mt-0.5 font-semibold text-text">
                  {selectedRider.activeOrderCount} / 2 orders
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-text-muted">
                  Last Server Update
                </dt>
                <dd className="tabular-data mt-0.5 font-semibold text-text">
                  {formatTime(selectedRider.updatedAt)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[11px] font-medium text-text-muted">
                  Persisted Coordinates
                </dt>
                <dd className="tabular-data mt-0.5 font-medium text-text-secondary">
                  {selectedHasCoords
                    ? formatCoordinates(
                        selectedRider.currentLatitude,
                        selectedRider.currentLongitude
                      )
                    : "No coordinates recorded yet"}
                </dd>
              </div>
            </dl>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Active Delivery Queue
                </h4>
                <span className="tabular-data text-xs text-text-muted">
                  FIFO
                </span>
              </div>

              {selectedRiderActiveOrders.length === 0 ? (
                <div className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-text-muted">
                  <Package
                    size={18}
                    weight="regular"
                    className="mx-auto mb-1 text-text-muted"
                    aria-hidden="true"
                  />
                  No active orders assigned to this rider.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedRiderActiveOrders.map((order, index) => {
                    const isCurrentLeg = index === 0;
                    const legLabel =
                      order.status === "rider_assigned"
                        ? "En route to pickup store"
                        : "En route to customer drop-off";

                    return (
                      <div
                        key={order.id}
                        className={`rounded-md border p-3 ${
                          isCurrentLeg
                            ? "border-primary/40 bg-primary-soft/25"
                            : "border-border bg-surface"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="tabular-data text-xs font-bold text-text">
                              #{order.id}
                            </span>
                            <StatusBadge status={order.status} compact />
                            {isCurrentLeg ? (
                              <span className="rounded-sm bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary-soft-text">
                                Active Leg
                              </span>
                            ) : (
                              <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">
                                Queued Next
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onInspectOrder(order.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                          >
                            <span>Details</span>
                            <ArrowSquareOut size={13} aria-hidden="true" />
                          </button>
                        </div>

                        <p className="mt-1.5 text-xs font-semibold text-text">
                          {order.customerName} ·{" "}
                          <span className="tabular-data">
                            {formatCurrency(order.amount)}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          Store: {order.store?.name || `Store #${order.storeId}`}
                        </p>
                        <p className="mt-0.5 text-[11px] text-text-muted">
                          {isCurrentLeg ? legLabel : "Waiting in rider FIFO queue"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </aside>
  );
});

export default RiderInspectorPanel;
