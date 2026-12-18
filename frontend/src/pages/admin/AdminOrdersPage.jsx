import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowClockwise,
  MagnifyingGlass,
  Plus,
  X,
} from "@phosphor-icons/react";
import { listOrders } from "../../api/ordersApi.js";
import { listRiders } from "../../api/ridersApi.js";
import { listStores } from "../../api/storesApi.js";
import ActionFeedbackBanner from "../../components/common/ActionFeedbackBanner.jsx";
import EmptyState from "../../components/common/EmptyState.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import AdminShell from "../../components/layout/AdminShell.jsx";
import AcceptOrderModal from "../../components/orders/AcceptOrderModal.jsx";
import CancelOrderModal from "../../components/orders/CancelOrderModal.jsx";
import CreateOrderModal from "../../components/orders/CreateOrderModal.jsx";
import OrderDetailDrawer from "../../components/orders/OrderDetailDrawer.jsx";
import OrderTable from "../../components/orders/OrderTable.jsx";
import { useAdminOrderActions } from "../../hooks/useAdminOrderActions.js";
import { usePolling } from "../../hooks/usePolling.js";
import { ADMIN_OPERATIONS_EVENTS } from "../../realtime/socketManager.js";
import { filterOrders } from "../../utils/orderHelpers.js";
import { ORDER_STATUSES, getStatusMeta } from "../../utils/statusConfig.js";

export default function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState("");

  const rawStatus = searchParams.get("status");
  const statusFilter =
    rawStatus && ORDER_STATUSES.includes(rawStatus) ? rawStatus : "all";

  const fetchOrdersWorkspace = useCallback(async (signal) => {
    const [orders, riders, stores] = await Promise.all([
      listOrders({ signal }),
      listRiders({ signal }),
      listStores({ signal }),
    ]);
    return { orders, riders, stores };
  }, []);

  const { data, error, isLoading, isFetching, liveStatus, refresh } =
    usePolling(fetchOrdersWorkspace, {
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

  const filtered = useMemo(
    () => filterOrders(orders, { status: statusFilter, query: searchQuery }),
    [orders, statusFilter, searchQuery]
  );

  const actions = useAdminOrderActions({ onAfterMutation: refresh });

  function selectStatus(nextStatus) {
    if (nextStatus === "all") {
      setSearchParams({});
    } else {
      setSearchParams({ status: nextStatus });
    }
  }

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
      title="Orders Management"
      subtitle="Search, filter, accept, cancel, and inspect full order status history"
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
              ? "Live refresh interrupted (showing last synced orders)"
              : "Failed to load orders"
          }
          message={error}
          onRetry={refresh}
        />
      ) : null}

      <section className="ops-card space-y-4 p-4" aria-label="Order filters">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <label htmlFor="orders-search" className="sr-only">
              Search orders
            </label>
            <MagnifyingGlass
              size={16}
              weight="regular"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <input
              id="orders-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search #id, customer, store, rider, reason..."
              className="block min-h-10 w-full rounded-md border border-border-strong bg-surface py-2 pr-9 pl-9 text-xs text-text placeholder:text-text-muted/70"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search query"
                className="absolute top-1/2 right-1.5 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-text-muted hover:bg-surface-muted hover:text-text"
              >
                <X size={14} weight="bold" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <p className="tabular-data text-xs font-medium text-text-muted">
            Showing{" "}
            <span className="font-bold text-text">{filtered.orders.length}</span>{" "}
            of{" "}
            <span className="font-bold text-text">
              {filtered.totalBeforeFilter}
            </span>{" "}
            orders
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter orders by status"
          className="flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            aria-pressed={statusFilter === "all"}
            onClick={() => selectStatus("all")}
            className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
              statusFilter === "all"
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-bg text-text-secondary hover:bg-surface-muted hover:text-text"
            }`}
          >
            All ({filtered.countsByStatus.all})
          </button>
          {ORDER_STATUSES.map((status) => {
            const meta = getStatusMeta(status);
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={active}
                onClick={() => selectStatus(status)}
                className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary text-on-primary"
                    : "border-border bg-bg text-text-secondary hover:bg-surface-muted hover:text-text"
                }`}
              >
                {meta.shortLabel} ({filtered.countsByStatus[status]})
              </button>
            );
          })}
        </div>
      </section>

      {isLoading && !data ? (
        <LoadingSkeleton variant="table" count={6} label="Loading orders table" />
      ) : filtered.orders.length === 0 ? (
        <EmptyState
          title="No matching orders"
          description={
            orders.length === 0
              ? "No orders exist yet. Create an order to start dispatching."
              : "No orders match the current status filter and search query."
          }
          action={
            orders.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  selectStatus("all");
                }}
                className="inline-flex min-h-9 items-center rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-muted"
              >
                Reset Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={actions.openCreateModal}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover"
              >
                <Plus size={14} weight="bold" aria-hidden="true" />
                <span>Create Order</span>
              </button>
            )
          }
        />
      ) : (
        <OrderTable
          orders={filtered.orders}
          ridersById={ridersById}
          onSelectOrder={actions.setSelectedOrderId}
          onAcceptOrder={actions.openAcceptModal}
          onCancelOrder={actions.openCancelModal}
        />
      )}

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
