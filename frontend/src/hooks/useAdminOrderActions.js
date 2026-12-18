import { useCallback, useState } from "react";
import { acceptOrder, cancelOrder, createOrder } from "../api/ordersApi.js";

export function useAdminOrderActions({ onAfterMutation } = {}) {
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [acceptTarget, setAcceptTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [modalError, setModalError] = useState("");
  const [drawerRefreshKey, setDrawerRefreshKey] = useState(0);
  const [feedback, setFeedback] = useState(null);

  const openAcceptModal = useCallback((order) => {
    setModalError("");
    setAcceptTarget(order);
  }, []);

  const openCancelModal = useCallback((order) => {
    setModalError("");
    setCancelTarget(order);
  }, []);

  const openCreateModal = useCallback(() => {
    setModalError("");
    setIsCreateOpen(true);
  }, []);

  const closeModals = useCallback(() => {
    if (isMutating) {
      return;
    }
    setModalError("");
    setAcceptTarget(null);
    setCancelTarget(null);
    setIsCreateOpen(false);
  }, [isMutating]);

  const confirmAccept = useCallback(
    async (order) => {
      setIsMutating(true);
      setModalError("");
      try {
        const result = await acceptOrder(order.id);
        setAcceptTarget(null);
        setDrawerRefreshKey((prev) => prev + 1);
        setFeedback({
          type: "success",
          message: result.queuedForRider
            ? `Order #${order.id} accepted and queued (all eligible riders currently busy).`
            : `Order #${order.id} accepted and assigned to ${result.order.rider?.name || "nearest rider"}.`,
        });
        await onAfterMutation?.();
      } catch (error) {
        setModalError(error?.message || "Failed to accept order");
      } finally {
        setIsMutating(false);
      }
    },
    [onAfterMutation]
  );

  const confirmCancel = useCallback(
    async (order, cancelReason) => {
      setIsMutating(true);
      setModalError("");
      try {
        await cancelOrder(order.id, cancelReason);
        setCancelTarget(null);
        setDrawerRefreshKey((prev) => prev + 1);
        setFeedback({
          type: "success",
          message: `Order #${order.id} cancelled.`,
        });
        await onAfterMutation?.();
      } catch (error) {
        setModalError(error?.message || "Failed to cancel order");
      } finally {
        setIsMutating(false);
      }
    },
    [onAfterMutation]
  );

  const confirmCreate = useCallback(
    async (payload) => {
      setIsMutating(true);
      setModalError("");
      try {
        const created = await createOrder(payload);
        setIsCreateOpen(false);
        setFeedback({
          type: "success",
          message: `Order #${created.id} created in placed status.`,
        });
        await onAfterMutation?.();
      } catch (error) {
        setModalError(error?.message || "Failed to create order");
      } finally {
        setIsMutating(false);
      }
    },
    [onAfterMutation]
  );

  const dismissFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return {
    selectedOrderId,
    setSelectedOrderId,
    acceptTarget,
    cancelTarget,
    isCreateOpen,
    isMutating,
    modalError,
    drawerRefreshKey,
    feedback,
    dismissFeedback,
    openAcceptModal,
    openCancelModal,
    openCreateModal,
    closeModals,
    confirmAccept,
    confirmCancel,
    confirmCreate,
  };
}
