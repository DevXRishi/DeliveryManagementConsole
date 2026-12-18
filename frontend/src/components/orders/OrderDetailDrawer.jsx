import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle, X, XCircle } from "@phosphor-icons/react";
import { getOrderById } from "../../api/ordersApi.js";
import {
  formatCoordinates,
  formatCurrency,
  formatDateTime,
  formatTime,
} from "../../utils/formatters.js";
import ErrorBanner from "../common/ErrorBanner.jsx";
import LoadingSkeleton from "../common/LoadingSkeleton.jsx";
import StatusBadge from "../common/StatusBadge.jsx";
import DeliveryProgressStepper from "./DeliveryProgressStepper.jsx";
import OrderCountdownBadge from "./OrderCountdownBadge.jsx";

export default function OrderDetailDrawer({
  orderId,
  ridersById = null,
  refreshKey = 0,
  showProgressStepper = false,
  onAcceptOrder = null,
  onCancelOrder = null,
  onClose,
}) {
  const titleId = useId();
  const closeButtonRef = useRef(null);

  const [manualReloadCount, setManualReloadCount] = useState(0);
  const requestKey = orderId
    ? `${orderId}:${refreshKey}:${manualReloadCount}`
    : null;

  const [drawerState, setDrawerState] = useState({
    key: null,
    order: null,
    error: "",
  });

  useEffect(() => {
    if (!orderId || !requestKey) {
      return undefined;
    }

    const controller = new AbortController();

    getOrderById(orderId, { signal: controller.signal })
      .then((detail) => {
        if (!controller.signal.aborted) {
          setDrawerState({ key: requestKey, order: detail, error: "" });
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError" && !controller.signal.aborted) {
          setDrawerState({
            key: requestKey,
            order: null,
            error: err?.message || "Failed to load order details",
          });
        }
      });

    return () => controller.abort();
  }, [orderId, requestKey]);

  const order =
    drawerState.order?.id === orderId ? drawerState.order : null;
  const error = drawerState.key === requestKey ? drawerState.error : "";
  const isLoading = Boolean(orderId) && drawerState.key !== requestKey;

  useEffect(() => {
    if (!orderId) {
      return undefined;
    }

    const previousFocusedElement = document.activeElement;
    closeButtonRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        onClose?.();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocusedElement instanceof HTMLElement) {
        previousFocusedElement.focus();
      }
    };
  }, [orderId, onClose]);

  if (!orderId) {
    return null;
  }

  const riderRecord =
    order?.riderId && ridersById ? ridersById.get(order.riderId) : null;
  const canAccept = order?.status === "placed";
  const canCancel = order?.status === "placed" || order?.status === "accepted";

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <button
        type="button"
        aria-label="Close order details backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-text/40 transition-opacity"
      />

      <div className="relative z-50 flex h-full w-full max-w-lg flex-col border-l border-border bg-surface shadow-lg">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <p className="tabular-data text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Order Record
            </p>
            <h2 id={titleId} className="truncate text-base font-bold text-text">
              Order #{orderId}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close order details"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
          >
            <X size={20} weight="regular" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error ? (
            <ErrorBanner
              title="Unable to load order details"
              message={error}
              onRetry={() => setManualReloadCount((prev) => prev + 1)}
            />
          ) : null}

          {isLoading && !order ? (
            <LoadingSkeleton variant="table" count={4} label="Loading order details" />
          ) : order ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-bg p-4">
                <div className="space-y-1">
                  <StatusBadge status={order.status} />
                  <div>
                    <OrderCountdownBadge order={order} />
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-text-muted">
                    Order Amount
                  </p>
                  <p className="tabular-data text-xl font-bold text-text">
                    {formatCurrency(order.amount)}
                  </p>
                </div>
              </div>

              {showProgressStepper ? (
                <DeliveryProgressStepper status={order.status} compact />
              ) : null}

              {canAccept || canCancel ? (
                <div className="flex flex-wrap gap-2">
                  {canAccept && onAcceptOrder ? (
                    <button
                      type="button"
                      onClick={() => onAcceptOrder(order)}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
                    >
                      <CheckCircle size={15} weight="bold" aria-hidden="true" />
                      <span>Accept Order</span>
                    </button>
                  ) : null}
                  {canCancel && onCancelOrder ? (
                    <button
                      type="button"
                      onClick={() => onCancelOrder(order)}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-md border border-status-cancelled-border bg-status-cancelled-bg px-3 py-2 text-xs font-semibold text-status-cancelled-text transition-colors hover:bg-red-100"
                    >
                      <XCircle size={15} weight="bold" aria-hidden="true" />
                      <span>Cancel Order</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {order.cancelReason ? (
                <div
                  className="rounded-lg border px-3.5 py-2.5 text-xs"
                  style={{
                    backgroundColor: "var(--color-status-cancelled-bg)",
                    borderColor: "var(--color-status-cancelled-border)",
                    color: "var(--color-status-cancelled-text)",
                  }}
                >
                  <p className="font-semibold">Cancellation Reason</p>
                  <p className="mt-0.5">{order.cancelReason}</p>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <section className="rounded-lg border border-border p-3.5 text-xs space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    Pickup Store
                  </p>
                  <p className="font-semibold text-text">
                    {order.store?.name || `Store #${order.storeId}`}
                  </p>
                  <p className="text-text-muted">{order.store?.address}</p>
                  <p className="tabular-data pt-1 text-[11px] text-text-secondary">
                    {formatCoordinates(
                      order.store?.latitude,
                      order.store?.longitude
                    )}
                  </p>
                </section>

                <section className="rounded-lg border border-border p-3.5 text-xs space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    Customer Drop-Off
                  </p>
                  <p className="font-semibold text-text">{order.customerName}</p>
                  <p className="tabular-data pt-1 text-[11px] text-text-secondary">
                    {formatCoordinates(
                      order.customerLatitude,
                      order.customerLongitude
                    )}
                  </p>
                </section>
              </div>

              <section className="rounded-lg border border-border p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    Assigned Rider
                  </p>
                  {riderRecord ? (
                    <StatusBadge
                      status={riderRecord.isOnline ? "online" : "offline"}
                      compact
                    />
                  ) : null}
                </div>
                {order.rider ? (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-text">
                        {order.rider.name} (Rider #{order.rider.id})
                      </p>
                      {riderRecord ? (
                        <span className="tabular-data text-[11px] font-semibold text-text-secondary">
                          {riderRecord.activeOrderCount} / 2 active orders
                        </span>
                      ) : null}
                    </div>
                    <p className="tabular-data text-[11px] text-text-muted">
                      Current GPS:{" "}
                      {formatCoordinates(
                        order.rider.currentLatitude,
                        order.rider.currentLongitude
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="text-text-muted">
                    {order.status === "accepted"
                      ? "No rider assigned yet (queued for next available rider)."
                      : "No rider assigned."}
                  </p>
                )}
              </section>

              <section className="space-y-2 text-xs">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                  Lifecycle Timestamps
                </p>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-bg p-3">
                  <div>
                    <span className="text-text-muted">Placed: </span>
                    <span className="tabular-data font-medium text-text">
                      {formatDateTime(order.createdAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted">Accepted: </span>
                    <span className="tabular-data font-medium text-text">
                      {formatDateTime(order.acceptedAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted">Assigned: </span>
                    <span className="tabular-data font-medium text-text">
                      {formatDateTime(order.assignedAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted">Picked Up: </span>
                    <span className="tabular-data font-medium text-text">
                      {formatDateTime(order.pickedUpAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted">Delivered: </span>
                    <span className="tabular-data font-medium text-text">
                      {formatDateTime(order.deliveredAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted">Cancelled: </span>
                    <span className="tabular-data font-medium text-text">
                      {formatDateTime(order.cancelledAt)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="space-y-2.5 text-xs">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                  Status History ({order.statusHistory?.length || 0})
                </p>
                {Array.isArray(order.statusHistory) &&
                order.statusHistory.length > 0 ? (
                  <ol className="space-y-2">
                    {order.statusHistory.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-lg border border-border bg-surface p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="tabular-data text-[11px] text-text-muted">
                              {entry.fromStatus || "new"} →
                            </span>
                            <StatusBadge status={entry.toStatus} compact />
                          </div>
                          <span className="tabular-data text-[11px] text-text-muted">
                            {formatTime(entry.changedAt)}
                          </span>
                        </div>
                        {entry.note ? (
                          <p className="mt-1.5 text-text-secondary">
                            {entry.note}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-text-muted">No status transitions recorded.</p>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
