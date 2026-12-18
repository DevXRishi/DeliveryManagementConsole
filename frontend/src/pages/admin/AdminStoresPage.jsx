import { useCallback, useMemo, useState } from "react";
import { ArrowClockwise, Plus, Storefront } from "@phosphor-icons/react";
import { createStore, listStores } from "../../api/storesApi.js";
import ActionFeedbackBanner from "../../components/common/ActionFeedbackBanner.jsx";
import EmptyState from "../../components/common/EmptyState.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import AdminShell from "../../components/layout/AdminShell.jsx";
import CreateStoreModal from "../../components/stores/CreateStoreModal.jsx";
import { usePolling } from "../../hooks/usePolling.js";
import { formatCoordinates, formatDateTime } from "../../utils/formatters.js";

export default function AdminStoresPage() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [feedback, setFeedback] = useState(null);

  const fetchStores = useCallback((signal) => listStores({ signal }), []);

  const { data, error, isLoading, isFetching, liveStatus, refresh } =
    usePolling(fetchStores, { intervalMs: 10000 });

  const stores = useMemo(() => data ?? [], [data]);

  async function handleCreateStore(payload) {
    setIsSubmitting(true);
    setModalError("");
    try {
      const created = await createStore(payload);
      setIsModalOpen(false);
      setFeedback({
        type: "success",
        message: `Store "${created.name}" (#${created.id}) created.`,
      });
      await refresh();
    } catch (err) {
      setModalError(err?.message || "Failed to create store");
    } finally {
      setIsSubmitting(false);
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
        onClick={() => {
          setModalError("");
          setIsModalOpen(true);
        }}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
      >
        <Plus size={14} weight="bold" aria-hidden="true" />
        <span>Add Store</span>
      </button>
    </div>
  );

  return (
    <AdminShell
      title="Stores Directory"
      subtitle="Pickup store locations and coordinates used for nearest-rider assignment"
      liveStatus={liveStatus}
      actions={topbarActions}
    >
      <ActionFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {error ? (
        <ErrorBanner
          title={
            data
              ? "Refresh failed (showing last synced stores)"
              : "Failed to load stores"
          }
          message={error}
          onRetry={refresh}
        />
      ) : null}

      {isLoading && !data ? (
        <LoadingSkeleton variant="table" count={5} label="Loading stores" />
      ) : stores.length === 0 ? (
        <EmptyState
          icon={Storefront}
          title="No stores configured"
          description="Add a store location to enable order creation."
          action={
            <button
              type="button"
              onClick={() => {
                setModalError("");
                setIsModalOpen(true);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover"
            >
              <Plus size={14} weight="bold" aria-hidden="true" />
              <span>Add Store</span>
            </button>
          }
        />
      ) : (
        <div className="ops-table-container">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                <th className="px-4 py-2.5">Store</th>
                <th className="px-4 py-2.5">Address</th>
                <th className="px-4 py-2.5">Coordinates</th>
                <th className="px-4 py-2.5">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {stores.map((store) => (
                <tr key={store.id} className="hover:bg-bg">
                  <td className="px-4 py-3 align-middle font-semibold text-text">
                    {store.name}{" "}
                    <span className="tabular-data text-text-muted">
                      #{store.id}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-middle text-text-secondary">
                    {store.address}
                  </td>
                  <td className="tabular-data px-4 py-3 align-middle text-text-secondary">
                    {formatCoordinates(store.latitude, store.longitude)}
                  </td>
                  <td className="tabular-data px-4 py-3 align-middle text-text-muted">
                    {formatDateTime(store.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateStoreModal
        key={isModalOpen ? "open" : "closed"}
        isOpen={isModalOpen}
        isSubmitting={isSubmitting}
        errorMessage={modalError}
        onSubmitStore={handleCreateStore}
        onClose={() => {
          if (!isSubmitting) {
            setModalError("");
            setIsModalOpen(false);
          }
        }}
      />
    </AdminShell>
  );
}
