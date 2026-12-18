import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowSquareOut,
  CheckCircle,
  Clock,
  MapPin,
  Package,
  Power,
} from "@phosphor-icons/react";
import { getCurrentSessionUser } from "../../api/authApi.js";
import { listOrders } from "../../api/ordersApi.js";
import { updateRiderAvailability } from "../../api/ridersApi.js";
import ActionFeedbackBanner from "../../components/common/ActionFeedbackBanner.jsx";
import EmptyState from "../../components/common/EmptyState.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import StatusBadge from "../../components/common/StatusBadge.jsx";
import RiderShell from "../../components/layout/RiderShell.jsx";
import OrderDetailDrawer from "../../components/orders/OrderDetailDrawer.jsx";
import ActiveDeliveryCard from "../../components/rider/ActiveDeliveryCard.jsx";
import { useAuth } from "../../context/authContext.js";
import { usePolling } from "../../hooks/usePolling.js";
import { RIDER_PORTAL_EVENTS } from "../../realtime/socketManager.js";
import {
  formatCoordinates,
  formatCurrency,
  formatDateTime,
  formatTime,
} from "../../utils/formatters.js";
import {
  RIDER_MAX_ACTIVE_ORDERS,
  categorizeRiderOrders,
  getRiderAssignmentEligibility,
  performAvailabilityUpdate,
} from "../../utils/riderHelpers.js";

const RiderHistoryList = memo(function RiderHistoryList({
  orders,
  emptyTitle,
  emptyDescription,
  isCancelledTab = false,
  onInspectOrder,
}) {
  if (orders.length === 0) {
    return (
      <EmptyState
        icon={Package}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  return (
    <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
      {orders.map((order) => {
        const timestampLabel = isCancelledTab ? "Cancelled" : "Delivered";
        const timestampValue = isCancelledTab
          ? order.cancelledAt
          : order.deliveredAt;

        return (
          <div
            key={order.id}
            className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="tabular-data text-sm font-bold text-text">
                  #{order.id}
                </span>
                <StatusBadge status={order.status} compact />
                <span className="text-xs font-semibold text-text">
                  {order.customerName}
                </span>
              </div>
              <p className="truncate text-xs text-text-secondary">
                {order.store?.name || `Store #${order.storeId}`}
                {order.store?.address ? ` · ${order.store.address}` : ""}
              </p>
              {order.cancelReason ? (
                <p className="text-xs text-status-cancelled-text">
                  Reason: {order.cancelReason}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
              <div className="text-left sm:text-right">
                <p className="tabular-data text-sm font-bold text-text">
                  {formatCurrency(order.amount)}
                </p>
                <p className="tabular-data text-[11px] text-text-muted">
                  {timestampLabel}: {formatDateTime(timestampValue)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onInspectOrder(order.id)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
              >
                <span>Details</span>
                <ArrowSquareOut size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
});

export default function RiderPortalPage() {
  const { user: authUser } = useAuth();
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [historyTab, setHistoryTab] = useState("completed");
  const [isUpdatingAvailability, setIsUpdatingAvailability] = useState(false);
  const [availabilitySyncAt, setAvailabilitySyncAt] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const isUpdatingRef = useRef(false);
  const prevCoordsKeyRef = useRef(null);
  const lastLocationChangeAtRef = useRef(null);

  const fetchRiderWorkspace = useCallback(async (signal) => {
    const [me, orders] = await Promise.all([
      getCurrentSessionUser({ signal }),
      listOrders({ signal }),
    ]);

    const coordsKey = `${me.currentLatitude ?? ""}:${me.currentLongitude ?? ""}`;
    if (
      prevCoordsKeyRef.current !== null &&
      prevCoordsKeyRef.current !== coordsKey
    ) {
      lastLocationChangeAtRef.current = new Date().toISOString();
    }
    prevCoordsKeyRef.current = coordsKey;

    return {
      me,
      orders,
      lastLocationChangeAt: lastLocationChangeAtRef.current,
    };
  }, []);

  const { data, error, isLoading, isFetching, liveStatus, refresh } =
    usePolling(fetchRiderWorkspace, {
      intervalMs: 1000,
      realtimeEvents: RIDER_PORTAL_EVENTS,
    });

  const profile = data?.me || authUser;
  const orders = useMemo(() => data?.orders ?? [], [data]);
  const lastLocationChangeAt = data?.lastLocationChangeAt ?? null;

  const { activeOrders, completedOrders, cancelledOrders } = useMemo(
    () => categorizeRiderOrders(orders),
    [orders]
  );

  const isOnline =
    typeof profile?.isOnline === "boolean" ? profile.isOnline : false;
  const eligibility = useMemo(
    () =>
      getRiderAssignmentEligibility({
        isOnline,
        activeCount: activeOrders.length,
      }),
    [isOnline, activeOrders.length]
  );

  const handleToggleAvailability = useCallback(async () => {
    const riderId = profile?.riderId;
    if (!riderId || isUpdatingRef.current) {
      return;
    }

    isUpdatingRef.current = true;
    setIsUpdatingAvailability(true);
    setFeedback(null);

    try {
      const updated = await performAvailabilityUpdate({
        riderId,
        nextOnline: !isOnline,
        updateAvailabilityFn: updateRiderAvailability,
      });
      setAvailabilitySyncAt(updated.updatedAt || null);
      setFeedback({
        type: "success",
        message: `Availability updated: you are now ${updated.isOnline ? "Online" : "Offline"}.`,
      });
      await refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err?.message ||
          "Failed to update availability. Previous status was preserved.",
      });
    } finally {
      isUpdatingRef.current = false;
      setIsUpdatingAvailability(false);
    }
  }, [profile?.riderId, isOnline, refresh]);

  const handleInspectOrder = useCallback((orderId) => {
    setSelectedOrderId(orderId);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setSelectedOrderId(null);
  }, []);

  const handleDismissFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  const topbarActions = useMemo(
    () => (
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
    ),
    [refresh, isFetching]
  );

  const locationTimestampDisplay = lastLocationChangeAt
    ? formatTime(lastLocationChangeAt)
    : availabilitySyncAt
      ? formatTime(availabilitySyncAt)
      : liveStatus.lastUpdated
        ? formatTime(liveStatus.lastUpdated)
        : "—";

  const locationTimestampHint = lastLocationChangeAt
    ? "GPS coordinate change observed"
    : availabilitySyncAt
      ? "Last profile update"
      : "Last server sync";

  return (
    <RiderShell
      title="My Deliveries"
      subtitle="Availability, server-synced GPS telemetry, and assigned delivery progress"
      liveStatus={liveStatus}
      actions={topbarActions}
    >
      <div className="space-y-6">
        <ActionFeedbackBanner
          feedback={feedback}
          onDismiss={handleDismissFeedback}
        />

        {error ? (
          <ErrorBanner
            title={
              data
                ? "Live sync interrupted (showing last confirmed data)"
                : "Unable to load Rider Portal data"
            }
            message={error}
            onRetry={refresh}
          />
        ) : null}

        <section
          aria-label="Rider overview and availability"
          className="rounded-lg border border-border bg-surface p-4 shadow-xs sm:p-5"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold tracking-tight text-text">
                  Welcome, {profile?.name || "Rider"}
                </h2>
                <StatusBadge
                  status={
                    typeof profile?.isOnline === "boolean"
                      ? isOnline
                        ? "online"
                        : "offline"
                      : "offline"
                  }
                />
              </div>
              <p className="text-xs text-text-secondary">
                Rider{" "}
                <span className="tabular-data font-semibold text-text">
                  #{profile?.riderId ?? "—"}
                </span>{" "}
                · {profile?.email}
              </p>
              <p
                className={`text-xs font-medium ${
                  eligibility.isEligible
                    ? "text-status-delivered-text"
                    : "text-text-muted"
                }`}
              >
                {eligibility.label} — {eligibility.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={isOnline}
                disabled={isUpdatingAvailability || !profile?.riderId}
                onClick={handleToggleAvailability}
                className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md border px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
                  isOnline
                    ? "border-border-strong bg-surface text-text hover:bg-surface-muted"
                    : "border-primary bg-primary text-on-primary hover:bg-primary-hover"
                }`}
              >
                <Power size={15} weight="bold" aria-hidden="true" />
                <span>
                  {isUpdatingAvailability
                    ? "Updating..."
                    : isOnline
                      ? "Go Offline"
                      : "Go Online"}
                </span>
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-border bg-bg p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                <Package size={14} aria-hidden="true" />
                <span>Active Capacity</span>
              </div>
              <p className="tabular-data mt-1 text-lg font-bold text-text">
                {activeOrders.length} / {RIDER_MAX_ACTIVE_ORDERS}
              </p>
              <p className="text-[11px] text-text-muted">
                Maximum 2 concurrent orders
              </p>
            </div>

            <div className="rounded-md border border-border bg-bg p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                <CheckCircle size={14} aria-hidden="true" />
                <span>Completed Deliveries</span>
              </div>
              <p className="tabular-data mt-1 text-lg font-bold text-text">
                {completedOrders.length}
              </p>
              <p className="text-[11px] text-text-muted">
                Confirmed delivered orders
              </p>
            </div>

            <div className="rounded-md border border-border bg-bg p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                <MapPin size={14} aria-hidden="true" />
                <span>Current GPS</span>
              </div>
              <p className="tabular-data mt-1 text-sm font-bold text-text">
                {formatCoordinates(
                  profile?.currentLatitude,
                  profile?.currentLongitude
                )}
              </p>
              <p className="text-[11px] text-text-muted">
                Server-persisted position
              </p>
            </div>

            <div className="rounded-md border border-border bg-bg p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                <Clock size={14} aria-hidden="true" />
                <span>Last Location / Sync</span>
              </div>
              <p className="tabular-data mt-1 text-sm font-bold text-text">
                {locationTimestampDisplay}
              </p>
              <p className="text-[11px] text-text-muted">
                {locationTimestampHint}
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="active-deliveries-heading" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="active-deliveries-heading"
                className="text-base font-bold text-text"
              >
                Active Deliveries ({activeOrders.length})
              </h2>
              <p className="text-xs text-text-muted">
                Lifecycle stages update automatically as server movement reaches
                store and customer destinations.
              </p>
            </div>
          </div>

          {isLoading && !data ? (
            <LoadingSkeleton
              variant="card"
              count={2}
              label="Loading active deliveries"
            />
          ) : activeOrders.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No active deliveries right now"
              description={
                isOnline
                  ? "You are online and ready. Newly accepted orders near your location will appear here automatically."
                  : "You are currently offline. Switch availability to Online when you are ready to accept dispatches."
              }
            />
          ) : (
            <div className="space-y-4">
              {activeOrders.map(
                ({ order, inferredQueuePosition, isCurrentDelivery }) => (
                  <ActiveDeliveryCard
                    key={order.id}
                    order={order}
                    inferredQueuePosition={inferredQueuePosition}
                    isCurrentDelivery={isCurrentDelivery}
                    onInspectOrder={handleInspectOrder}
                  />
                )
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="delivery-history-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                id="delivery-history-heading"
                className="text-base font-bold text-text"
              >
                Delivery History
              </h2>
              <p className="text-xs text-text-muted">
                Completed and cancelled orders assigned to your account.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Filter rider order history"
              className="inline-flex rounded-md border border-border bg-surface-muted p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={historyTab === "completed"}
                onClick={() => setHistoryTab("completed")}
                className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === "completed"
                    ? "bg-surface text-text shadow-xs"
                    : "text-text-secondary hover:text-text"
                }`}
              >
                Completed ({completedOrders.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={historyTab === "cancelled"}
                onClick={() => setHistoryTab("cancelled")}
                className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === "cancelled"
                    ? "bg-surface text-text shadow-xs"
                    : "text-text-secondary hover:text-text"
                }`}
              >
                Cancelled ({cancelledOrders.length})
              </button>
            </div>
          </div>

          {isLoading && !data ? (
            <LoadingSkeleton
              variant="table"
              count={3}
              label="Loading delivery history"
            />
          ) : historyTab === "completed" ? (
            <RiderHistoryList
              orders={completedOrders}
              emptyTitle="No completed deliveries yet"
              emptyDescription="Finished deliveries will be archived here with timestamps and payout totals."
              onInspectOrder={handleInspectOrder}
            />
          ) : (
            <RiderHistoryList
              orders={cancelledOrders}
              isCancelledTab
              emptyTitle="No cancelled deliveries"
              emptyDescription="Any assigned deliveries that were cancelled will appear here."
              onInspectOrder={handleInspectOrder}
            />
          )}
        </section>
      </div>

      <OrderDetailDrawer
        orderId={selectedOrderId}
        showProgressStepper
        onClose={handleCloseDrawer}
      />
    </RiderShell>
  );
}
