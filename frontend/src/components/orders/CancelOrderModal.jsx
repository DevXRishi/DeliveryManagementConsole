import { useState } from "react";
import { WarningCircle, XCircle } from "@phosphor-icons/react";
import { validateCancelReason } from "../../utils/orderHelpers.js";
import Modal from "../common/Modal.jsx";

const PRESET_REASONS = [
  "Customer requested cancellation",
  "Store temporarily unable to fulfill",
  "Duplicate order placed by mistake",
];

export default function CancelOrderModal({
  order,
  isSubmitting = false,
  errorMessage = "",
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState("");

  if (!order) {
    return null;
  }

  const activeError = validationError || errorMessage;

  function handleSubmit(event) {
    event.preventDefault();
    const check = validateCancelReason(reason);
    if (!check.valid) {
      setValidationError(check.error);
      return;
    }
    setValidationError("");
    onConfirm(order, check.value);
  }

  return (
    <Modal
      isOpen={Boolean(order)}
      onClose={onClose}
      isBusy={isSubmitting}
      title={`Cancel Order #${order.id}`}
      description={`Only placed or accepted orders can be cancelled. Current status: ${order.status}.`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {activeError ? (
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
            <span>{activeError}</span>
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            Quick reasons
          </p>
          <div className="flex flex-wrap gap-1.5">
            {PRESET_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setReason(preset);
                  setValidationError("");
                }}
                className="rounded border border-border bg-bg px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor="cancel-reason-input"
              className="block text-xs font-semibold text-text"
            >
              Cancellation reason
            </label>
            <span className="tabular-data text-[11px] text-text-muted">
              {reason.trim().length}/100
            </span>
          </div>
          <textarea
            id="cancel-reason-input"
            name="cancelReason"
            rows={3}
            maxLength={100}
            required
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              if (validationError) {
                setValidationError("");
              }
            }}
            placeholder="Enter the reason recorded in order status history..."
            className="mt-1.5 block w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted/60"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-50"
          >
            Keep Order
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-destructive px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-destructive-hover disabled:cursor-not-allowed disabled:opacity-65"
          >
            <XCircle size={15} weight="bold" aria-hidden="true" />
            <span>{isSubmitting ? "Cancelling..." : "Confirm Cancel"}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
