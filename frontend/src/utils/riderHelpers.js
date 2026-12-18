export const RIDER_MAX_ACTIVE_ORDERS = 2;

export const DELIVERY_PROGRESS_STEPS = [
  {
    key: "placed",
    label: "Placed",
    shortLabel: "Placed",
  },
  {
    key: "accepted",
    label: "Accepted",
    shortLabel: "Accepted",
  },
  {
    key: "rider_assigned",
    label: "Rider Assigned",
    shortLabel: "Assigned",
  },
  {
    key: "picked_up",
    label: "Picked Up",
    shortLabel: "Picked Up",
  },
  {
    key: "delivered",
    label: "Delivered",
    shortLabel: "Delivered",
  },
];

const STAGE_COPY = {
  placed: {
    headline: "Order placed",
    description: "Waiting for operations acceptance before dispatch.",
  },
  accepted: {
    headline: "Accepted & queued",
    description: "Order accepted and waiting for rider capacity.",
  },
  rider_assigned: {
    headline: "Head to pickup store",
    description:
      "Server movement is routing you to the store for automatic pickup.",
  },
  picked_up: {
    headline: "Head to customer drop-off",
    description:
      "Order picked up. Server movement is routing you to the customer destination.",
  },
  delivered: {
    headline: "Delivered",
    description: "Order arrived at customer destination and is completed.",
  },
  cancelled: {
    headline: "Order cancelled",
    description: "This order was cancelled and is closed for delivery.",
  },
};

export function getDeliveryProgressState(status) {
  const stageMeta = STAGE_COPY[status] || {
    headline: String(status || "Unknown stage"),
    description: "Status recorded by the operations server.",
  };

  if (status === "cancelled") {
    return {
      isCancelled: true,
      currentIndex: -1,
      headline: stageMeta.headline,
      description: stageMeta.description,
      steps: DELIVERY_PROGRESS_STEPS.map((step) => ({
        ...step,
        state: "cancelled",
      })),
    };
  }

  const currentIndex = DELIVERY_PROGRESS_STEPS.findIndex(
    (step) => step.key === status
  );

  const steps = DELIVERY_PROGRESS_STEPS.map((step, index) => {
    if (currentIndex === -1) {
      return { ...step, state: "upcoming" };
    }
    if (status === "delivered" || index < currentIndex) {
      return { ...step, state: "completed" };
    }
    if (index === currentIndex) {
      return { ...step, state: "current" };
    }
    return { ...step, state: "upcoming" };
  });

  return {
    isCancelled: false,
    currentIndex,
    headline: stageMeta.headline,
    description: stageMeta.description,
    steps,
  };
}

function compareAscByDateThenId(aDate, aId, bDate, bId) {
  const aMs = aDate ? new Date(aDate).getTime() : Infinity;
  const bMs = bDate ? new Date(bDate).getTime() : Infinity;
  if (aMs !== bMs) {
    return aMs - bMs;
  }
  return Number(aId) - Number(bId);
}

function compareDescByDateThenId(aDate, aId, bDate, bId) {
  const aMs = aDate ? new Date(aDate).getTime() : -Infinity;
  const bMs = bDate ? new Date(bDate).getTime() : -Infinity;
  if (aMs !== bMs) {
    return bMs - aMs;
  }
  return Number(bId) - Number(aId);
}

export function categorizeRiderOrders(orders = []) {
  const activeOrders = [];
  const completedOrders = [];
  const cancelledOrders = [];

  for (const order of orders) {
    if (order.status === "rider_assigned" || order.status === "picked_up") {
      activeOrders.push(order);
    } else if (order.status === "delivered") {
      completedOrders.push(order);
    } else if (order.status === "cancelled") {
      cancelledOrders.push(order);
    }
  }

  activeOrders.sort((a, b) =>
    compareAscByDateThenId(a.assignedAt, a.id, b.assignedAt, b.id)
  );
  completedOrders.sort((a, b) =>
    compareDescByDateThenId(
      a.deliveredAt || a.createdAt,
      a.id,
      b.deliveredAt || b.createdAt,
      b.id
    )
  );
  cancelledOrders.sort((a, b) =>
    compareDescByDateThenId(
      a.cancelledAt || a.createdAt,
      a.id,
      b.cancelledAt || b.createdAt,
      b.id
    )
  );

  const annotatedActiveOrders = activeOrders.map((order, index) => ({
    order,
    inferredQueuePosition: index + 1,
    isCurrentDelivery: index === 0,
  }));

  return {
    activeOrders: annotatedActiveOrders,
    completedOrders,
    cancelledOrders,
  };
}

export function getRiderAssignmentEligibility({
  isOnline = false,
  activeCount = 0,
}) {
  const safeCount = Math.max(0, Number(activeCount) || 0);
  const openSlots = Math.max(0, RIDER_MAX_ACTIVE_ORDERS - safeCount);

  if (!isOnline) {
    return {
      isEligible: false,
      openSlots,
      label: "Unavailable for New Orders",
      description:
        safeCount > 0
          ? "You are offline. Current assigned deliveries continue until completed."
          : "Switch availability to Online to receive automatic assignments.",
    };
  }

  if (safeCount >= RIDER_MAX_ACTIVE_ORDERS) {
    return {
      isEligible: false,
      openSlots: 0,
      label: "At Capacity (2 / 2 Active)",
      description:
        "Maximum active capacity reached. New orders can assign once a delivery completes.",
    };
  }

  return {
    isEligible: true,
    openSlots,
    label: "Available for Assignments",
    description: `${openSlots} assignment ${openSlots === 1 ? "slot" : "slots"} open.`,
  };
}

export async function performAvailabilityUpdate({
  riderId,
  nextOnline,
  updateAvailabilityFn,
}) {
  if (!riderId) {
    throw new Error("Authenticated rider profile ID is unavailable");
  }
  const updatedRider = await updateAvailabilityFn(
    riderId,
    Boolean(nextOnline)
  );
  return updatedRider;
}
