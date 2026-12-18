import { useState } from "react";
import { Plus, WarningCircle } from "@phosphor-icons/react";
import { validateCreateStoreInput } from "../../utils/orderHelpers.js";
import Modal from "../common/Modal.jsx";

export default function CreateStoreModal({
  isOpen,
  isSubmitting = false,
  errorMessage = "",
  onSubmitStore,
  onClose,
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");

  if (!isOpen) {
    return null;
  }

  const activeBanner = formError || errorMessage;

  function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    const check = validateCreateStoreInput({
      name,
      address,
      latitude,
      longitude,
    });

    if (!check.isValid) {
      setFieldErrors(check.errors);
      setFormError("Please fix the highlighted store fields.");
      return;
    }

    setFieldErrors({});
    onSubmitStore(check.payload);
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      isBusy={isSubmitting}
      title="Add Store Location"
      description="Create a pickup store used for order dispatch and nearest-rider distance calculations."
      maxWidthClass="max-w-md"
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

        <div>
          <label
            htmlFor="store-name"
            className="block text-xs font-semibold text-text"
          >
            Store Name
          </label>
          <input
            id="store-name"
            type="text"
            maxLength={120}
            required
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: "" }));
              }
            }}
            placeholder="e.g., Civil Lines Fresh Mart"
            className="mt-1.5 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text"
          />
          {fieldErrors.name ? (
            <p className="mt-1 text-xs font-medium text-destructive">
              {fieldErrors.name}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="store-address"
            className="block text-xs font-semibold text-text"
          >
            Address
          </label>
          <textarea
            id="store-address"
            rows={2}
            maxLength={500}
            required
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              if (fieldErrors.address) {
                setFieldErrors((prev) => ({ ...prev, address: "" }));
              }
            }}
            placeholder="Civil Lines, Nagpur, Maharashtra"
            className="mt-1.5 block w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text"
          />
          {fieldErrors.address ? (
            <p className="mt-1 text-xs font-medium text-destructive">
              {fieldErrors.address}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="store-lat"
              className="block text-xs font-semibold text-text"
            >
              Latitude
            </label>
            <input
              id="store-lat"
              type="number"
              step="any"
              required
              value={latitude}
              onChange={(event) => {
                setLatitude(event.target.value);
                if (fieldErrors.latitude) {
                  setFieldErrors((prev) => ({ ...prev, latitude: "" }));
                }
              }}
              placeholder="21.1520"
              className="tabular-data mt-1.5 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text"
            />
            {fieldErrors.latitude ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.latitude}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="store-lng"
              className="block text-xs font-semibold text-text"
            >
              Longitude
            </label>
            <input
              id="store-lng"
              type="number"
              step="any"
              required
              value={longitude}
              onChange={(event) => {
                setLongitude(event.target.value);
                if (fieldErrors.longitude) {
                  setFieldErrors((prev) => ({ ...prev, longitude: "" }));
                }
              }}
              placeholder="79.0710"
              className="tabular-data mt-1.5 block min-h-10 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-text"
            />
            {fieldErrors.longitude ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.longitude}
              </p>
            ) : null}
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
            disabled={isSubmitting}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-65"
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            <span>{isSubmitting ? "Creating..." : "Create Store"}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
