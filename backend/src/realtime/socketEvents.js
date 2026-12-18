export const ADMIN_ROOM = "role:admin";

export function getRiderRoom(riderId) {
  return `rider:${riderId}`;
}

export const SOCKET_EVENTS = {
  ORDER_CREATED: "order:created",
  ORDER_ACCEPTED: "order:accepted",
  ORDER_ASSIGNED: "order:assigned",
  ORDER_CANCELLED: "order:cancelled",
  ORDER_PICKED_UP: "order:picked_up",
  ORDER_DELIVERED: "order:delivered",
  RIDER_LOCATION_UPDATED: "rider:location_updated",
  RIDER_AVAILABILITY_CHANGED: "rider:availability_changed",
};

let activeEmitter = null;

export function setSocketEmitter(emitter) {
  activeEmitter = emitter || null;
}

export function clearSocketEmitter() {
  activeEmitter = null;
}

function emitToRooms(rooms, eventName, payload) {
  if (!activeEmitter || !Array.isArray(rooms) || rooms.length === 0) {
    return;
  }

  try {
    let target = activeEmitter;
    for (const room of rooms) {
      target = target.to(room);
    }
    target.emit(eventName, payload);
  } catch (error) {
    console.error(
      `Failed to emit socket event ${eventName}:`,
      error.message || "Unknown error"
    );
  }
}

export function emitOrderCreated(order) {
  if (!order?.id) {
    return;
  }
  emitToRooms([ADMIN_ROOM], SOCKET_EVENTS.ORDER_CREATED, {
    orderId: order.id,
    status: order.status,
    storeId: order.storeId,
    createdAt: order.createdAt,
  });
}

export function emitOrderAccepted({ orderId, storeId, acceptedAt }) {
  if (!orderId) {
    return;
  }
  emitToRooms([ADMIN_ROOM], SOCKET_EVENTS.ORDER_ACCEPTED, {
    orderId,
    status: "accepted",
    storeId,
    acceptedAt,
  });
}

export function emitOrderAssigned({ orderId, storeId, riderId, assignedAt }) {
  if (!orderId || !riderId) {
    return;
  }
  emitToRooms([ADMIN_ROOM, getRiderRoom(riderId)], SOCKET_EVENTS.ORDER_ASSIGNED, {
    orderId,
    status: "rider_assigned",
    storeId,
    riderId,
    assignedAt,
  });
}

export function emitOrderCancelled({
  orderId,
  storeId,
  fromStatus = null,
  cancelReason = null,
  cancelledAt,
}) {
  if (!orderId) {
    return;
  }
  emitToRooms([ADMIN_ROOM], SOCKET_EVENTS.ORDER_CANCELLED, {
    orderId,
    status: "cancelled",
    fromStatus,
    storeId,
    riderId: null,
    cancelReason,
    cancelledAt,
  });
}

export function emitOrderPickedUp({ orderId, storeId, riderId, pickedUpAt }) {
  if (!orderId || !riderId) {
    return;
  }
  emitToRooms(
    [ADMIN_ROOM, getRiderRoom(riderId)],
    SOCKET_EVENTS.ORDER_PICKED_UP,
    {
      orderId,
      status: "picked_up",
      storeId,
      riderId,
      pickedUpAt,
    }
  );
}

export function emitOrderDelivered({ orderId, storeId, riderId, deliveredAt }) {
  if (!orderId || !riderId) {
    return;
  }
  emitToRooms(
    [ADMIN_ROOM, getRiderRoom(riderId)],
    SOCKET_EVENTS.ORDER_DELIVERED,
    {
      orderId,
      status: "delivered",
      storeId,
      riderId,
      deliveredAt,
    }
  );
}

export function emitRiderLocationUpdated({
  riderId,
  currentLatitude,
  currentLongitude,
  updatedAt,
}) {
  if (!riderId) {
    return;
  }
  emitToRooms(
    [ADMIN_ROOM, getRiderRoom(riderId)],
    SOCKET_EVENTS.RIDER_LOCATION_UPDATED,
    {
      riderId,
      currentLatitude,
      currentLongitude,
      updatedAt,
    }
  );
}

export function emitRiderAvailabilityChanged({
  riderId,
  isOnline,
  activeOrderCount,
  updatedAt,
}) {
  if (!riderId) {
    return;
  }
  emitToRooms(
    [ADMIN_ROOM, getRiderRoom(riderId)],
    SOCKET_EVENTS.RIDER_AVAILABILITY_CHANGED,
    {
      riderId,
      isOnline,
      activeOrderCount,
      updatedAt,
    }
  );
}
