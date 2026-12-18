import { memo } from "react";
import { ArrowSquareOut, MapPin, Storefront } from "@phosphor-icons/react";
import {
  formatCoordinates,
  formatCurrency,
  formatDateTime,
} from "../../utils/formatters.js";
import StatusBadge from "../common/StatusBadge.jsx";
import DeliveryProgressStepper from "../orders/DeliveryProgressStepper.jsx";

const ActiveDeliveryCard = memo(function ActiveDeliveryCard({
  order,
  inferredQueuePosition,
  isCurrentDelivery,
  onInspectOrder,
}) {
  return (
    <article className="rounded-lg border border-border bg-surface p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="tabular-data text-base font-bold text-text">
              Order #{order.id}
            </h3>
            <StatusBadge status={order.status} />
            {isCurrentDelivery ? (
              <span className="rounded-sm bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-soft-text">
                Active Delivery (FIFO #1)
              </span>
            ) : (
              <span
                className="rounded-sm border border-border bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-text-secondary"
                title="Estimated position derived client-side from assignment timestamp"
              >
                Queued Next (Est. FIFO #{inferredQueuePosition})
              </span>
            )}
          </div>
          <p className="text-[11px] text-text-muted">
            {isCurrentDelivery
              ? "Oldest assigned active order (derived from assignment timestamp)."
              : "Waiting behind your current active delivery in FIFO order."}
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-[11px] font-medium text-text-muted">Amount</p>
            <p className="tabular-data text-base font-bold text-text">
              {formatCurrency(order.amount)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onInspectOrder(order.id)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
          >
            <span>Details &amp; History</span>
            <ArrowSquareOut size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-4">
        <DeliveryProgressStepper status={order.status} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-md border border-border bg-bg p-3 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            <Storefront size={14} weight="regular" aria-hidden="true" />
            <span>Pickup Store</span>
          </div>
          <p className="mt-1 font-semibold text-text">
            {order.store?.name || `Store #${order.storeId}`}
          </p>
          {order.store?.address ? (
            <p className="mt-0.5 text-text-secondary">{order.store.address}</p>
          ) : null}
          <p className="tabular-data mt-1 text-[11px] text-text-muted">
            {formatCoordinates(order.store?.latitude, order.store?.longitude)}
          </p>
        </div>

        <div className="rounded-md border border-border bg-bg p-3 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            <MapPin size={14} weight="regular" aria-hidden="true" />
            <span>Customer Drop-Off</span>
          </div>
          <p className="mt-1 font-semibold text-text">{order.customerName}</p>
          <p className="tabular-data mt-1 text-[11px] text-text-muted">
            {formatCoordinates(order.customerLatitude, order.customerLongitude)}
          </p>
        </div>
      </div>

      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t border-border pt-3 text-[11px] text-text-muted">
        <div>
          <dt className="inline">Assigned: </dt>
          <dd className="tabular-data inline font-medium text-text-secondary">
            {formatDateTime(order.assignedAt)}
          </dd>
        </div>
        <div>
          <dt className="inline">Picked Up: </dt>
          <dd className="tabular-data inline font-medium text-text-secondary">
            {formatDateTime(order.pickedUpAt)}
          </dd>
        </div>
        <div>
          <dt className="inline">Placed: </dt>
          <dd className="tabular-data inline font-medium text-text-secondary">
            {formatDateTime(order.createdAt)}
          </dd>
        </div>
      </dl>
    </article>
  );
});

export default ActiveDeliveryCard;
