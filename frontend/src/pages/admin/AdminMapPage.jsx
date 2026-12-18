import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowClockwise } from "@phosphor-icons/react";
import { listOrders } from "../../api/ordersApi.js";
import { listRiders, updateRiderAvailability } from "../../api/ridersApi.js";
import { listStores } from "../../api/storesApi.js";
import ActionFeedbackBanner from "../../components/common/ActionFeedbackBanner.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import AdminShell from "../../components/layout/AdminShell.jsx";
import OperationsMap from "../../components/map/OperationsMap.jsx";
import RiderInspectorPanel from "../../components/map/RiderInspectorPanel.jsx";
import AcceptOrderModal from "../../components/orders/AcceptOrderModal.jsx";
import CancelOrderModal from "../../components/orders/CancelOrderModal.jsx";
import OrderDetailDrawer from "../../components/orders/OrderDetailDrawer.jsx";
import { useAdminOrderActions } from "../../hooks/useAdminOrderActions.js";
import { usePolling } from "../../hooks/usePolling.js";
import { ADMIN_OPERATIONS_EVENTS } from "../../realtime/socketManager.js";
import {
  buildSelectedRiderLegs,
  filterMapRiders,
  getRiderActiveOrders,
  toLatLngTuple,
} from "../../utils/mapHelpers.js";

const STORES_SYNC_INTERVAL_MS = 30000;

export default function AdminMapPage() {
  const [filterMode, setFilterMode] = useState("all");
  const [selectedRiderId, setSelectedRiderId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [updatingRiderId, setUpdatingRiderId] = useState(null);
  const [riderFeedback, setRiderFeedback] = useState(null);

  const cachedStoresRef = useRef([]);
  const lastStoresSyncAtRef = useRef(0);
  const forceStoreSyncRef = useRef(true);
  const ridersRef = useRef([]);

  const fetchMapSnapshot = useCallback(async (signal) => {
    const now = Date.now();
    const shouldFetchStores =
      forceStoreSyncRef.current ||
      cachedStoresRef.current.length === 0 ||
      now - lastStoresSyncAtRef.current >= STORES_SYNC_INTERVAL_MS;

    const [riders, orders, maybeStores] = await Promise.all([
      listRiders({ signal }),
      listOrders({ signal }),
      shouldFetchStores ? listStores({ signal }) : Promise.resolve(null),
    ]);

    if (Array.isArray(maybeStores)) {
      cachedStoresRef.current = maybeStores;
      lastStoresSyncAtRef.current = now;
      forceStoreSyncRef.current = false;
    }

    return {
      riders,
      orders,
      stores: cachedStoresRef.current,
    };
  }, []);

  const { data, error, isLoading, isFetching, liveStatus, refresh } =
    usePolling(fetchMapSnapshot, {
      intervalMs: 1000,
      realtimeEvents: ADMIN_OPERATIONS_EVENTS,
    });

  const handleAfterOrderMutation = useCallback(async () => {
    forceStoreSyncRef.current = true;
    await refresh();
  }, [refresh]);

  const actions = useAdminOrderActions({
    onAfterMutation: handleAfterOrderMutation,
  });

  const riders = useMemo(() => data?.riders ?? [], [data]);
  const orders = useMemo(() => data?.orders ?? [], [data]);
  const stores = useMemo(() => data?.stores ?? [], [data]);
  const ridersById = useMemo(
    () => new Map(riders.map((r) => [r.riderId, r])),
    [riders]
  );

  useEffect(() => {
    ridersRef.current = riders;
  }, [riders]);

  const filteredRiders = useMemo(
    () => filterMapRiders(riders, filterMode),
    [riders, filterMode]
  );

  const resolvedSelectedRider = useMemo(() => {
    if (riders.length === 0) {
      return null;
    }
    if (selectedRiderId !== null) {
      const explicit = riders.find((r) => r.riderId === selectedRiderId);
      if (explicit) {
        return explicit;
      }
    }
    return (
      riders.find((r) => Number(r.activeOrderCount || 0) > 0) ||
      riders.find((r) => r.isOnline) ||
      riders[0]
    );
  }, [riders, selectedRiderId]);

  const selectedRiderActiveOrders = useMemo(
    () =>
      getRiderActiveOrders(
        orders,
        resolvedSelectedRider ? resolvedSelectedRider.riderId : null
      ),
    [orders, resolvedSelectedRider]
  );

  const selectedRiderLegs = useMemo(
    () =>
      buildSelectedRiderLegs(resolvedSelectedRider, selectedRiderActiveOrders),
    [resolvedSelectedRider, selectedRiderActiveOrders]
  );

  const fleetCounts = useMemo(() => {
    let onlineRiders = 0;
    let activeOrders = 0;
    let queuedAccepted = 0;
    let placedOrders = 0;

    for (const rider of riders) {
      if (rider.isOnline) {
        onlineRiders += 1;
      }
    }
    for (const order of orders) {
      if (order.status === "rider_assigned" || order.status === "picked_up") {
        activeOrders += 1;
      } else if (order.status === "accepted") {
        queuedAccepted += 1;
      } else if (order.status === "placed") {
        placedOrders += 1;
      }
    }

    return {
      onlineRiders,
      activeOrders,
      queuedAccepted,
      placedOrders,
    };
  }, [riders, orders]);

  const handleSelectRider = useCallback((riderId) => {
    setSelectedRiderId(riderId);
    const rider = ridersRef.current.find((r) => r.riderId === riderId);
    const coords = rider
      ? toLatLngTuple(rider.currentLatitude, rider.currentLongitude)
      : null;
    if (coords) {
      setFocusRequest({
        type: "rider",
        coords,
        nonce: Date.now() + Math.random(),
      });
    }
  }, []);

  const handleFitAll = useCallback(() => {
    setFocusRequest({
      type: "fit_all",
      nonce: Date.now() + Math.random(),
    });
  }, []);

  const handleManualRefresh = useCallback(() => {
    forceStoreSyncRef.current = true;
    return refresh();
  }, [refresh]);

  const handleToggleAvailability = useCallback(
    async (rider) => {
      setUpdatingRiderId(rider.riderId);
      setRiderFeedback(null);
      try {
        const updated = await updateRiderAvailability(
          rider.riderId,
          !rider.isOnline
        );
        setRiderFeedback({
          type: "success",
          message: `${updated.name} is now ${updated.isOnline ? "Online" : "Offline"}.`,
        });
        await refresh();
      } catch (err) {
        setRiderFeedback({
          type: "error",
          message: err?.message || "Failed to update rider availability",
        });
      } finally {
        setUpdatingRiderId(null);
      }
    },
    [refresh]
  );

  const handleDismissFeedback = useCallback(() => {
    actions.dismissFeedback();
    setRiderFeedback(null);
  }, [actions]);

  const handleCloseDrawer = useCallback(() => {
    actions.setSelectedOrderId(null);
  }, [actions]);

  const topbarActions = useMemo(
    () => (
      <button
        type="button"
        onClick={handleManualRefresh}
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
    [handleManualRefresh, isFetching]
  );

  const activeFeedback = actions.feedback || riderFeedback;

  return (
    <AdminShell
      title="Live Operations Map"
      subtitle="Server-persisted rider telemetry, store hubs, and active customer legs"
      liveStatus={liveStatus}
      actions={topbarActions}
    >
      <ActionFeedbackBanner
        feedback={activeFeedback}
        onDismiss={handleDismissFeedback}
      />

      {error ? (
        <ErrorBanner
          title={
            data
              ? "Live refresh interrupted (showing last synced map data)"
              : "Unable to load live map snapshot"
          }
          message={error}
          onRetry={handleManualRefresh}
        />
      ) : null}

      <section
        aria-label="Live fleet metrics"
        className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-text-muted">
            Online Riders
          </p>
          <p className="tabular-data mt-0.5 text-lg font-bold text-text">
            {fleetCounts.onlineRiders}{" "}
            <span className="text-xs font-medium text-text-muted">
              / {riders.length}
            </span>
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-text-muted">
            Active Deliveries
          </p>
          <p className="tabular-data mt-0.5 text-lg font-bold text-text">
            {fleetCounts.activeOrders}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-text-muted">
            Queued for Rider
          </p>
          <p className="tabular-data mt-0.5 text-lg font-bold text-text">
            {fleetCounts.queuedAccepted}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5 shadow-xs">
          <p className="text-[11px] font-medium text-text-muted">
            Pending Accept
          </p>
          <p className="tabular-data mt-0.5 text-lg font-bold text-text">
            {fleetCounts.placedOrders}
          </p>
        </div>
      </section>

      {isLoading && !data ? (
        <LoadingSkeleton
          variant="card"
          count={2}
          label="Loading live operations map"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <OperationsMap
              stores={stores}
              riders={filteredRiders}
              selectedRiderId={resolvedSelectedRider?.riderId ?? null}
              selectedRiderLegs={selectedRiderLegs}
              focusRequest={focusRequest}
              onSelectRider={handleSelectRider}
              onFitAll={handleFitAll}
            />
          </div>

          <div className="lg:col-span-4">
            <RiderInspectorPanel
              riders={filteredRiders}
              allRiderCount={riders.length}
              filterMode={filterMode}
              onFilterChange={setFilterMode}
              selectedRider={resolvedSelectedRider}
              selectedRiderActiveOrders={selectedRiderActiveOrders}
              updatingRiderId={updatingRiderId}
              onSelectRider={handleSelectRider}
              onToggleAvailability={handleToggleAvailability}
              onInspectOrder={actions.setSelectedOrderId}
            />
          </div>
        </div>
      )}

      <OrderDetailDrawer
        orderId={actions.selectedOrderId}
        ridersById={ridersById}
        refreshKey={actions.drawerRefreshKey}
        onAcceptOrder={actions.openAcceptModal}
        onCancelOrder={actions.openCancelModal}
        onClose={handleCloseDrawer}
      />

      <AcceptOrderModal
        order={actions.acceptTarget}
        isSubmitting={actions.isMutating}
        errorMessage={actions.modalError}
        onConfirm={actions.confirmAccept}
        onClose={actions.closeModals}
      />

      <CancelOrderModal
        key={actions.cancelTarget?.id || "closed"}
        order={actions.cancelTarget}
        isSubmitting={actions.isMutating}
        errorMessage={actions.modalError}
        onConfirm={actions.confirmCancel}
        onClose={actions.closeModals}
      />
    </AdminShell>
  );
}
