import { useState } from "react";
import { MapPin, Plus, WarningCircle } from "@phosphor-icons/react";
import { validateCreateOrderInput } from "../../utils/orderHelpers.js";
import Modal from "../common/Modal.jsx";

export default function CreateOrderModal({
  isOpen,
  stores = [],
  isSubmitting = false,
  errorMessage = "",
  onSubmitOrder,
  onClose,
}) {
  const defaultStoreId = stores[0]?.id ? String(stores[0].id) : "";
  const [storeId, setStoreId] = useState(defaultStoreId);
  const [customerName, setCustomerName] = useState("");
  const [customerLatitude, setCustomerLatitude] = useState("");
  const [customerLongitude, setCustomerLongitude] = useState("");
  const [amount, setAmount] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");

  if (!isOpen) {
    return null;
  }

  const effectiveStoreId = storeId || defaultStoreId;
  const selectedStore =
    stores.find((s) => String(s.id) === String(effectiveStoreId)) || null;
  const activeBanner = formError || errorMessage;

  function applyNearbyCoordinates() {
    if (!selectedStore) {
      return;
    }
    const nextLat = (Number(selectedStore.latitude) + 0.0085).toFixed(4);
    const nextLng = (Number(selectedStore.longitude) + 0.0065).toFixed(4);
    setCustomerLatitude(nextLat);
    setCustomerLongitude(nextLng);
    setFieldErrors((prev) => ({
      ...prev,
      customerLatitude: "",
      customerLongitude: "",
    }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    const check = validateCreateOrderInput({
      storeId: effectiveStoreId,
      customerName,
      customerLatitude,
      customerLongitude,
      amount,
    });

    if (!check.isValid) {
      setFieldErrors(check.errors);
      setFormError("Please fix the highlighted fields before creating the order.");
      return;
    }

    setFieldErrors({});
    onSubmitOrder(check.payload);
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      isBusy={isSubmitting}
      title="Create New Order"
      description="Orders are always created in placed status on the backend and wait for admin acceptance."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {activeBanner ? (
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
            <span>{activeBanner}</span>
          </div>
        ) : null}

        {stores.length === 0 ? (
          <p className="rounded-md border border-status-placed-border bg-status-placed-bg px-3 py-2.5 text-xs font-medium text-status-placed-text">
            No stores available. Create or seed a store before placing an order.
          </p>
        ) : null}

        <div>
          <label
            htmlFor="order-store"
            className="block text-xs font-semibold text-text"
          >
            Pickup Store
          </label>
          <select
            id="order-store"
            value={effectiveStoreId}
            disabled={isSubmitting || stores.length === 0}
            onChange={(event) => {
              setStoreId(event.target.value);
              if (fieldErrors.storeId) {
                setFieldErrors((prev) => ({ ...prev, storeId: "" }));
              }
            }}
            className="mt-1.5 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text"
          >
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.name} ({store.address})
              </option>
            ))}
          </select>
          {fieldErrors.storeId ? (
            <p className="mt-1 text-xs font-medium text-destructive">
              {fieldErrors.storeId}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="order-customer-name"
              className="block text-xs font-semibold text-text"
            >
              Customer Name
            </label>
            <input
              id="order-customer-name"
              type="text"
              maxLength={100}
              required
              value={customerName}
              onChange={(event) => {
                setCustomerName(event.target.value);
                if (fieldErrors.customerName) {
                  setFieldErrors((prev) => ({ ...prev, customerName: "" }));
                }
              }}
              placeholder="e.g., Rohan Deshpande"
              className="mt-1.5 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted/60"
            />
            {fieldErrors.customerName ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.customerName}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="order-amount"
              className="block text-xs font-semibold text-text"
            >
              Amount (INR)
            </label>
            <input
              id="order-amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                if (fieldErrors.amount) {
                  setFieldErrors((prev) => ({ ...prev, amount: "" }));
                }
              }}
              placeholder="e.g., 425.00"
              className="tabular-data mt-1.5 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted/60"
            />
            {fieldErrors.amount ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.amount}
              </p>
            ) : null}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-text">
              Customer Drop-Off Coordinates
            </span>
            {selectedStore ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={applyNearbyCoordinates}
                className="inline-flex items-center gap-1 rounded border border-border bg-bg px-2 py-1 text-[11px] font-semibold text-primary-soft-text transition-colors hover:bg-primary-soft"
              >
                <MapPin size={12} weight="bold" aria-hidden="true" />
                <span>Fill nearby store drop-off</span>
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="order-lat"
                className="block text-[11px] font-medium text-text-muted"
              >
                Latitude (-90 to 90)
              </label>
              <input
                id="order-lat"
                type="number"
                step="any"
                required
                value={customerLatitude}
                onChange={(event) => {
                  setCustomerLatitude(event.target.value);
                  if (fieldErrors.customerLatitude) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      customerLatitude: "",
                    }));
                  }
                }}
                placeholder="21.1483"
                className="tabular-data mt-1 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted/60"
              />
              {fieldErrors.customerLatitude ? (
                <p className="mt-1 text-xs font-medium text-destructive">
                  {fieldErrors.customerLatitude}
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="order-lng"
                className="block text-[11px] font-medium text-text-muted"
              >
                Longitude (-180 to 180)
              </label>
              <input
                id="order-lng"
                type="number"
                step="any"
                required
                value={customerLongitude}
                onChange={(event) => {
                  setCustomerLongitude(event.target.value);
                  if (fieldErrors.customerLongitude) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      customerLongitude: "",
                    }));
                  }
                }}
                placeholder="79.0871"
                className="tabular-data mt-1 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted/60"
              />
              {fieldErrors.customerLongitude ? (
                <p className="mt-1 text-xs font-medium text-destructive">
                  {fieldErrors.customerLongitude}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || stores.length === 0}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-65"
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            <span>{isSubmitting ? "Creating Order..." : "Create Order"}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
