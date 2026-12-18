import { Eye } from "@phosphor-icons/react";
import {
  formatCoordinates,
  formatCurrency,
  formatDateTime,
} from "../../utils/formatters.js";
import StatusBadge from "../common/StatusBadge.jsx";
import OrderCountdownBadge from "./OrderCountdownBadge.jsx";

export default function OrderTable({
  orders = [],
  ridersById = null,
  onSelectOrder,
  onAcceptOrder = null,
  onCancelOrder = null,
}) {
  return (
    <div className="ops-table-container">
      <table className="w-full min-w-[820px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-border bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            <th className="px-4 py-2.5">Order</th>
            <th className="px-4 py-2.5">Store & Customer</th>
            <th className="px-4 py-2.5">Status</th>
            <th className="px-4 py-2.5">Rider</th>
            <th className="px-4 py-2.5 text-right">Amount</th>
            <th className="px-4 py-2.5">Created</th>
            <th className="px-4 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {orders.map((order) => {
            const riderMeta =
              order.riderId && ridersById ? ridersById.get(order.riderId) : null;
            const canAccept = order.status === "placed";
            const canCancel =
              order.status === "placed" || order.status === "accepted";

            return (
              <tr
                key={order.id}
                className="transition-colors hover:bg-bg"
              >
                <td className="px-4 py-3 align-top">
                  <button
                    type="button"
                    onClick={() => onSelectOrder?.(order.id)}
                    className="tabular-data font-semibold text-primary hover:underline"
                  >
                    #{order.id}
                  </button>
                </td>
                <td className="px-4 py-3 align-top">
                  <p className="font-semibold text-text">
                    {order.customerName}
                  </p>
                  <p className="text-[11px] text-text-secondary">
                    {order.store?.name || `Store #${order.storeId}`}
                  </p>
                  <p className="tabular-data mt-0.5 text-[11px] text-text-muted">
                    {formatCoordinates(
                      order.customerLatitude,
                      order.customerLongitude
                    )}
                  </p>
                </td>
                <td className="px-4 py-3 align-top">
                  <div className="flex flex-col items-start gap-1">
                    <StatusBadge status={order.status} />
                    <OrderCountdownBadge order={order} />
                    {order.cancelReason ? (
                      <p className="max-w-[200px] truncate text-[11px] text-status-cancelled-text" title={order.cancelReason}>
                        {order.cancelReason}
                      </p>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-3 align-top">
                  {order.rider ? (
                    <div className="space-y-0.5">
                      <p className="font-medium text-text">{order.rider.name}</p>
                      {riderMeta ? (
                        <p className="tabular-data text-[11px] text-text-muted">
                          {riderMeta.isOnline ? "Online" : "Offline"} ·{" "}
                          {riderMeta.activeOrderCount}/2 active
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-text-muted">
                      {order.status === "accepted"
                        ? "Queued for rider"
                        : "Unassigned"}
                    </span>
                  )}
                </td>
                <td className="tabular-data px-4 py-3 text-right align-top font-semibold text-text">
                  {formatCurrency(order.amount)}
                </td>
                <td className="tabular-data px-4 py-3 align-top whitespace-nowrap text-text-muted">
                  {formatDateTime(order.createdAt)}
                </td>
                <td className="px-4 py-3 text-right align-top">
                  <div className="inline-flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectOrder?.(order.id)}
                      className="inline-flex min-h-8 items-center gap-1 rounded border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
                    >
                      <Eye size={13} weight="regular" aria-hidden="true" />
                      <span>Details</span>
                    </button>
                    {canAccept && onAcceptOrder ? (
                      <button
                        type="button"
                        onClick={() => onAcceptOrder(order)}
                        className="inline-flex min-h-8 items-center rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-on-primary transition-colors hover:bg-primary-hover"
                      >
                        Accept
                      </button>
                    ) : null}
                    {canCancel && onCancelOrder ? (
                      <button
                        type="button"
                        onClick={() => onCancelOrder(order)}
                        className="inline-flex min-h-8 items-center rounded border border-status-cancelled-border bg-status-cancelled-bg px-2.5 py-1 text-[11px] font-semibold text-status-cancelled-text transition-colors hover:bg-red-100"
                      >
                        Cancel
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
