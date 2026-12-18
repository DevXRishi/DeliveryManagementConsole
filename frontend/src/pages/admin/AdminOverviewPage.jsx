import { useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ArrowClockwise,
  ArrowRight,
  CheckCircle,
  ClockCountdown,
  Package,
  Plus,
  Truck,
  Users,
} from "@phosphor-icons/react";
import { listOrders } from "../../api/ordersApi.js";
import { listRiders } from "../../api/ridersApi.js";
import { listStores } from "../../api/storesApi.js";
import ActionFeedbackBanner from "../../components/common/ActionFeedbackBanner.jsx";
import EmptyState from "../../components/common/EmptyState.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import KpiCard from "../../components/common/KpiCard.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import StatusBadge from "../../components/common/StatusBadge.jsx";
import AdminShell from "../../components/layout/AdminShell.jsx";
import AcceptOrderModal from "../../components/orders/AcceptOrderModal.jsx";
import CancelOrderModal from "../../components/orders/CancelOrderModal.jsx";
import CreateOrderModal from "../../components/orders/CreateOrderModal.jsx";
import OrderDetailDrawer from "../../components/orders/OrderDetailDrawer.jsx";
import OrderTable from "../../components/orders/OrderTable.jsx";
import { useAdminOrderActions } from "../../hooks/useAdminOrderActions.js";
import { usePolling } from "../../hooks/usePolling.js";
import { ADMIN_OPERATIONS_EVENTS } from "../../realtime/socketManager.js";
import { formatCoordinates } from "../../utils/formatters.js";
import { computeOrderKpis } from "../../utils/orderHelpers.js";
import { ORDER_STATUSES, getStatusMeta } from "../../utils/statusConfig.js";

export default function AdminOverviewPage() {
  const fetchOverviewWithAbort = useCallback(async (signal) => {
    const [orders, riders, stores] = await Promise.all([
      listOrders({ signal }),
      listRiders({ signal }),
      listStores({ signal }),
    ]);
    return { orders, riders, stores };
  }, []);

  const { data, error, isLoading, isFetching, liveStatus, refresh } =
    usePolling(fetchOverviewWithAbort, {
      intervalMs: 2500,
      realtimeEvents: ADMIN_OPERATIONS_EVENTS,
    });

  const orders = useMemo(() => data?.orders ?? [], [data]);
  const riders = useMemo(() => data?.riders ?? [], [data]);
  const stores = useMemo(() => data?.stores ?? [], [data]);

  const ridersById = useMemo(
    () => new Map(riders.map((r) => [r.riderId, r])),
    [riders]
  );

  const kpis = useMemo(
    () => computeOrderKpis(orders, riders),
    [orders, riders]
  );

  const pendingOrders = useMemo(
    () => orders.filter((order) => order.status === "placed"),
    [orders]
  );

  const recentOrders = useMemo(() => orders.slice(0, 8), [orders]);

  const actions = useAdminOrderActions({ onAfterMutation: refresh });

  const topbarActions = (
    <div className="flex items-center gap-2">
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
      <button
        type="button"
        onClick={actions.openCreateModal}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
      >
        <Plus size={14} weight="bold" aria-hidden="true" />
        <span>Create Order</span>
      </button>
    </div>
  );

  return (
    <AdminShell
      title="Operations Overview"
      subtitle="Real-time order pipeline, pending acceptances, and rider load"
      liveStatus={liveStatus}
      actions={topbarActions}
    >
      <ActionFeedbackBanner
        feedback={actions.feedback}
        onDismiss={actions.dismissFeedback}
      />

      {error ? (
        <ErrorBanner
          title={
            data
              ? "Live refresh interrupted (showing last synced snapshot)"
              : "Failed to load dashboard data"
          }
          message={error}
          onRetry={refresh}
        />
      ) : null}

      <section aria-label="Operational KPI metrics">
        {isLoading && !data ? (
          <LoadingSkeleton variant="cards" count={5} label="Loading KPI metrics" />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard
              label="Total Orders"
              value={kpis.totalOrders}
              sublabel={`${kpis.cancelledCount} cancelled overall`}
              icon={Package}
              highlight="neutral"
            />
            <KpiCard
              label="Needs Action"
              value={kpis.needsAttentionCount}
              sublabel="Placed · 2m server auto-cancel"
              icon={ClockCountdown}
              highlight="warning"
            />
            <KpiCard
              label="Queued"
              value={kpis.queuedCount}
              sublabel="Accepted · awaiting free rider"
              icon={Package}
              highlight="primary"
            />
            <KpiCard
              label="In Transit"
              value={kpis.inTransitCount}
              sublabel={`${kpis.countsByStatus.rider_assigned} assigned · ${kpis.countsByStatus.picked_up} picked up`}
              icon={Truck}
              highlight="accent"
            />
            <KpiCard
              label="Fleet Capacity"
              value={`${kpis.usedActiveSlots} / ${kpis.totalCapacitySlots}`}
              sublabel={`${kpis.onlineRidersCount} online riders · ${kpis.deliveredCount} delivered`}
              icon={Users}
              highlight="success"
            />
          </div>
        )}
      </section>

      <section aria-label="Order status summary" className="ops-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <h2 className="text-sm font-bold text-text">Lifecycle Breakdown</h2>
          <Link
            to="/admin/orders"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <span>Open Orders Workspace</span>
            <ArrowRight size={13} weight="bold" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {ORDER_STATUSES.map((status) => {
            const meta = getStatusMeta(status);
            return (
              <Link
                key={status}
                to={`/admin/orders?status=${status}`}
                className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-bg p-3 transition-colors hover:border-primary hover:bg-primary-soft/25"
              >
                <StatusBadge status={status} compact />
                <div className="flex items-baseline justify-between gap-2">
                  <span className="tabular-data text-lg font-bold text-text">
                    {kpis.countsByStatus[status]}
                  </span>
                  <span className="text-[11px] font-medium text-text-muted">
                    {meta.shortLabel}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section aria-label="Pending orders needing action" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-text">
              Pending Admin Acceptance ({pendingOrders.length})
            </h2>
            <p className="text-xs text-text-muted">
              Orders in placed status automatically cancel on the server if not
              accepted within 2 minutes.
            </p>
          </div>
          {pendingOrders.length > 0 ? (
            <Link
              to="/admin/orders?status=placed"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Filter placed in Orders
            </Link>
          ) : null}
        </div>

        {isLoading && !data ? (
          <LoadingSkeleton variant="table" count={3} label="Loading pending orders" />
        ) : pendingOrders.length === 0 ? (
          <EmptyState
            icon={CheckCircle}
            title="No pending placed orders"
            description="All placed orders have been accepted or resolved. New orders appear here automatically."
          />
        ) : (
          <OrderTable
            orders={pendingOrders.slice(0, 6)}
            ridersById={ridersById}
            onSelectOrder={actions.setSelectedOrderId}
            onAcceptOrder={actions.openAcceptModal}
            onCancelOrder={actions.openCancelModal}
          />
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="space-y-3 xl:col-span-2" aria-label="Recent orders">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-text">Recent Orders</h2>
              <p className="text-xs text-text-muted">
                Latest {recentOrders.length} of {orders.length} orders ordered by
                creation time
              </p>
            </div>
            <Link
              to="/admin/orders"
              className="text-xs font-semibold text-primary hover:underline"
            >
              View all ({orders.length})
            </Link>
          </div>

          {isLoading && !data ? (
            <LoadingSkeleton variant="table" count={4} label="Loading recent orders" />
          ) : recentOrders.length === 0 ? (
            <EmptyState
              title="No orders yet"
              description="Create your first order to start dispatch and rider tracking."
              action={
                <button
                  type="button"
                  onClick={actions.openCreateModal}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover"
                >
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  <span>Create Order</span>
                </button>
              }
            />
          ) : (
            <OrderTable
              orders={recentOrders}
              ridersById={ridersById}
              onSelectOrder={actions.setSelectedOrderId}
              onAcceptOrder={actions.openAcceptModal}
              onCancelOrder={actions.openCancelModal}
            />
          )}
        </section>

        <section className="space-y-3" aria-label="Rider fleet load">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-text">
                Fleet Load ({riders.length})
              </h2>
              <p className="text-xs text-text-muted">
                Max 2 active orders per online rider
              </p>
            </div>
            <Link
              to="/admin/riders"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Manage riders
            </Link>
          </div>

          {isLoading && !data ? (
            <LoadingSkeleton variant="table" count={4} label="Loading rider fleet" />
          ) : riders.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No riders registered"
              description="Seed or register rider accounts to begin automatic assignment."
            />
          ) : (
            <div className="ops-card divide-y divide-border">
              {riders.slice(0, 8).map((rider) => (
                <div
                  key={rider.riderId}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-text">
                      {rider.name}
                    </p>
                    <p className="tabular-data mt-0.5 text-[11px] text-text-muted">
                      {formatCoordinates(
                        rider.currentLatitude,
                        rider.currentLongitude
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge
                      status={rider.isOnline ? "online" : "offline"}
                      compact
                    />
                    <span className="tabular-data text-[11px] font-semibold text-text-secondary">
                      {rider.activeOrderCount} / 2 active
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <OrderDetailDrawer
        orderId={actions.selectedOrderId}
        ridersById={ridersById}
        refreshKey={actions.drawerRefreshKey}
        onAcceptOrder={actions.openAcceptModal}
        onCancelOrder={actions.openCancelModal}
        onClose={() => actions.setSelectedOrderId(null)}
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

      <CreateOrderModal
        key={actions.isCreateOpen ? "open" : "closed"}
        isOpen={actions.isCreateOpen}
        stores={stores}
        isSubmitting={actions.isMutating}
        errorMessage={actions.modalError}
        onSubmitOrder={actions.confirmCreate}
        onClose={actions.closeModals}
      />
    </AdminShell>
  );
}
