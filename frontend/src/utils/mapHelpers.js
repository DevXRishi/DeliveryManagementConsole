export const DEFAULT_MAP_CENTER = [21.1458, 79.0882];
export const DEFAULT_MAP_ZOOM = 13;

function parseFiniteCoordinate(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function hasValidCoordinates(latitude, longitude) {
  const lat = parseFiniteCoordinate(latitude);
  const lng = parseFiniteCoordinate(longitude);
  if (lat === null || lng === null) {
    return false;
  }
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function toLatLngTuple(latitude, longitude) {
  if (!hasValidCoordinates(latitude, longitude)) {
    return null;
  }
  return [Number(latitude), Number(longitude)];
}

export function getRiderActiveOrders(orders = [], riderId) {
  if (!riderId) {
    return [];
  }

  return orders
    .filter(
      (order) =>
        order.riderId === riderId &&
        (order.status === "rider_assigned" || order.status === "picked_up")
    )
    .slice()
    .sort((a, b) => {
      const aAssigned = a.assignedAt ? new Date(a.assignedAt).getTime() : Infinity;
      const bAssigned = b.assignedAt ? new Date(b.assignedAt).getTime() : Infinity;
      if (aAssigned !== bAssigned) {
        return aAssigned - bAssigned;
      }
      return Number(a.id) - Number(b.id);
    });
}

export function buildSelectedRiderLegs(rider, activeOrders = []) {
  if (!rider || activeOrders.length === 0) {
    return {
      activeTargetOrder: null,
      routePolylines: [],
      customerMarkers: [],
    };
  }

  const riderCoords = toLatLngTuple(
    rider.currentLatitude,
    rider.currentLongitude
  );
  const activeTargetOrder = activeOrders[0];
  const routePolylines = [];
  const customerMarkers = [];

  activeOrders.forEach((order, index) => {
    const isCurrentTarget = index === 0;
    const storeCoords = toLatLngTuple(
      order.store?.latitude,
      order.store?.longitude
    );
    const customerCoords = toLatLngTuple(
      order.customerLatitude,
      order.customerLongitude
    );

    if (customerCoords) {
      customerMarkers.push({
        orderId: order.id,
        customerName: order.customerName,
        status: order.status,
        storeName: order.store?.name || `Store #${order.storeId}`,
        position: customerCoords,
        isCurrentTarget,
        queuePosition: index + 1,
      });
    }

    if (!isCurrentTarget) {
      return;
    }

    if (order.status === "rider_assigned") {
      if (riderCoords && storeCoords) {
        routePolylines.push({
          id: `order-${order.id}-to-store`,
          positions: [riderCoords, storeCoords],
          legType: "to_store",
        });
      }
      if (storeCoords && customerCoords) {
        routePolylines.push({
          id: `order-${order.id}-store-to-customer`,
          positions: [storeCoords, customerCoords],
          legType: "planned_delivery",
        });
      }
    } else if (order.status === "picked_up") {
      if (riderCoords && customerCoords) {
        routePolylines.push({
          id: `order-${order.id}-to-customer`,
          positions: [riderCoords, customerCoords],
          legType: "to_customer",
        });
      }
    }
  });

  return {
    activeTargetOrder,
    routePolylines,
    customerMarkers,
  };
}

export function filterMapRiders(riders = [], filterMode = "all") {
  if (filterMode === "online") {
    return riders.filter((rider) => rider.isOnline);
  }
  if (filterMode === "active") {
    return riders.filter((rider) => Number(rider.activeOrderCount || 0) > 0);
  }
  return riders;
}

export function computeMapViewportBounds(stores = [], riders = []) {
  const points = [];

  for (const store of stores) {
    const coords = toLatLngTuple(store.latitude, store.longitude);
    if (coords) {
      points.push(coords);
    }
  }

  for (const rider of riders) {
    const coords = toLatLngTuple(rider.currentLatitude, rider.currentLongitude);
    if (coords) {
      points.push(coords);
    }
  }

  return points;
}
