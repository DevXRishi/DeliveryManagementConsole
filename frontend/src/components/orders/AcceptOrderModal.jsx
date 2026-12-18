import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { formatCurrency } from "../../utils/formatters.js";
import Modal from "../common/Modal.jsx";

export default function AcceptOrderModal({
  order,
  isSubmitting = false,
  errorMessage = "",
  onConfirm,
  onClose,
}) {
  if (!order) {
    return null;
  }

  return (
    <Modal
      isOpen={Boolean(order)}
      onClose={onClose}
      isBusy={isSubmitting}
      title={`Accept Order #${order.id}`}
      description="Confirm acceptance to trigger automatic nearest-rider assignment on the backend."
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--color-status-cancelled-bg)",
              borderColor: "var(--color-status-cancelled-border)",
              color: "var(--color-status-cancelled-text)",
            }}
          >
            <WarningCircle
              size={16}
              weight="regular"
              className="mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="rounded-lg border border-border bg-bg p-3.5 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-text-muted">Customer</span>
            <span className="font-semibold text-text">{order.customerName}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-text-muted">Store</span>
            <span className="font-semibold text-text">
              {order.store?.name || `Store #${order.storeId}`}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-text-muted">Amount</span>
            <span className="tabular-data font-semibold text-text">
              {formatCurrency(order.amount)}
            </span>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-text-secondary">
          If an online rider has fewer than 2 active orders, the server assigns
          the nearest one immediately. Otherwise the order stays in{" "}
          <span className="font-semibold text-text">accepted</span> status until
          capacity opens.
        </p>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onConfirm(order)}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-65"
          >
            <CheckCircle size={15} weight="bold" aria-hidden="true" />
            <span>{isSubmitting ? "Accepting..." : "Confirm Accept"}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
