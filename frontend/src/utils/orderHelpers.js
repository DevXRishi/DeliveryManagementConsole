import { ORDER_STATUSES } from "./statusConfig.js";

const MAX_PG_INT = 2147483647;
const MAX_AMOUNT = 99999999.99;

export const DEFAULT_AUTO_CANCEL_TIMEOUT_SECONDS = 120;

export function getEstimatedAutoCancelState(
  order,
  nowMs = Date.now(),
  timeoutSeconds = DEFAULT_AUTO_CANCEL_TIMEOUT_SECONDS
) {
  if (!order || order.status !== "placed" || !order.createdAt) {
    return {
      isPlaced: false,
      remainingSeconds: null,
      isExpiredEstimate: false,
      isUrgent: false,
    };
  }

  const createdMs = new Date(order.createdAt).getTime();
  if (Number.isNaN(createdMs)) {
    return {
      isPlaced: true,
      remainingSeconds: null,
      isExpiredEstimate: false,
      isUrgent: false,
    };
  }

  const elapsedSeconds = Math.floor((nowMs - createdMs) / 1000);
  const remainingSeconds = Math.max(0, timeoutSeconds - elapsedSeconds);

  return {
    isPlaced: true,
    remainingSeconds,
    isExpiredEstimate: remainingSeconds === 0,
    isUrgent: remainingSeconds <= 30,
  };
}

export function computeOrderKpis(orders = [], riders = []) {
  const countsByStatus = {
    placed: 0,
    accepted: 0,
    rider_assigned: 0,
    picked_up: 0,
    delivered: 0,
    cancelled: 0,
  };

  for (const order of orders) {
    if (order?.status && Object.hasOwn(countsByStatus, order.status)) {
      countsByStatus[order.status] += 1;
    }
  }

  let onlineRidersCount = 0;
  let activeEligibleRidersCount = 0;
  let usedActiveSlots = 0;

  for (const rider of riders) {
    const activeCount = Number(rider?.activeOrderCount || 0);
    if (rider?.isOnline) {
      onlineRidersCount += 1;
      if (rider?.isActive !== false) {
        activeEligibleRidersCount += 1;
        usedActiveSlots += Math.min(2, Math.max(0, activeCount));
      }
    }
  }

  const totalCapacitySlots = activeEligibleRidersCount * 2;
  const availableSlots = Math.max(0, totalCapacitySlots - usedActiveSlots);

  return {
    totalOrders: orders.length,
    countsByStatus,
    needsAttentionCount: countsByStatus.placed,
    queuedCount: countsByStatus.accepted,
    inTransitCount: countsByStatus.rider_assigned + countsByStatus.picked_up,
    deliveredCount: countsByStatus.delivered,
    cancelledCount: countsByStatus.cancelled,
    totalRidersCount: riders.length,
    onlineRidersCount,
    totalCapacitySlots,
    usedActiveSlots,
    availableSlots,
  };
}

export function filterOrders(
  orders = [],
  { status = "all", query = "" } = {}
) {
  const normalizedQuery = query.trim().toLowerCase();

  const searchMatched = normalizedQuery
    ? orders.filter((order) => {
        const searchableValues = [
          String(order.id ?? ""),
          `#${order.id ?? ""}`,
          order.customerName || "",
          order.store?.name || "",
          order.store?.address || "",
          order.rider?.name || "",
          order.status || "",
          order.cancelReason || "",
        ];
        return searchableValues.some((val) =>
          val.toLowerCase().includes(normalizedQuery)
        );
      })
    : orders;

  const countsByStatus = { all: searchMatched.length };
  for (const statusKey of ORDER_STATUSES) {
    countsByStatus[statusKey] = 0;
  }
  for (const order of searchMatched) {
    if (Object.hasOwn(countsByStatus, order.status)) {
      countsByStatus[order.status] += 1;
    }
  }

  const filtered =
    status && status !== "all"
      ? searchMatched.filter((order) => order.status === status)
      : searchMatched;

  return {
    orders: filtered,
    countsByStatus,
    totalBeforeFilter: orders.length,
    totalMatchingSearch: searchMatched.length,
  };
}

export function validateCreateOrderInput({
  storeId,
  customerName,
  customerLatitude,
  customerLongitude,
  amount,
}) {
  const errors = {};

  const parsedStoreId = Number(storeId);
  if (
    !storeId ||
    !Number.isInteger(parsedStoreId) ||
    parsedStoreId <= 0 ||
    parsedStoreId > MAX_PG_INT
  ) {
    errors.storeId = "Select a valid store";
  }

  const trimmedName = typeof customerName === "string" ? customerName.trim() : "";
  if (!trimmedName || trimmedName.length > 100) {
    errors.customerName = "Customer name must be 1 to 100 characters";
  }

  const lat = Number(customerLatitude);
  if (
    customerLatitude === "" ||
    customerLatitude === null ||
    customerLatitude === undefined ||
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90
  ) {
    errors.customerLatitude = "Latitude must be between -90 and 90";
  }

  const lng = Number(customerLongitude);
  if (
    customerLongitude === "" ||
    customerLongitude === null ||
    customerLongitude === undefined ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    errors.customerLongitude = "Longitude must be between -180 and 180";
  }

  const rawAmount = Number(amount);
  const roundedAmount = Math.round(rawAmount * 100) / 100;
  if (
    amount === "" ||
    amount === null ||
    amount === undefined ||
    !Number.isFinite(rawAmount) ||
    roundedAmount <= 0 ||
    roundedAmount > MAX_AMOUNT
  ) {
    errors.amount = `Amount must be between 0.01 and ${MAX_AMOUNT}`;
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    payload: {
      storeId: parsedStoreId,
      customerName: trimmedName,
      customerLatitude: lat,
      customerLongitude: lng,
      amount: roundedAmount,
    },
  };
}

export function validateCancelReason(reason) {
  const trimmed = typeof reason === "string" ? reason.trim() : "";
  if (!trimmed) {
    return { valid: false, error: "Cancellation reason is required", value: "" };
  }
  if (trimmed.length > 100) {
    return {
      valid: false,
      error: "Cancellation reason must not exceed 100 characters",
      value: trimmed,
    };
  }
  return { valid: true, error: "", value: trimmed };
}

export function validateCreateStoreInput({
  name,
  address,
  latitude,
  longitude,
}) {
  const errors = {};
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const trimmedAddress = typeof address === "string" ? address.trim() : "";

  if (!trimmedName || trimmedName.length > 120) {
    errors.name = "Store name must be 1 to 120 characters";
  }

  if (!trimmedAddress || trimmedAddress.length > 500) {
    errors.address = "Store address must be 1 to 500 characters";
  }

  const lat = Number(latitude);
  if (
    latitude === "" ||
    latitude === null ||
    latitude === undefined ||
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90
  ) {
    errors.latitude = "Latitude must be between -90 and 90";
  }

  const lng = Number(longitude);
  if (
    longitude === "" ||
    longitude === null ||
    longitude === undefined ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    errors.longitude = "Longitude must be between -180 and 180";
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    payload: {
      name: trimmedName,
      address: trimmedAddress,
      latitude: lat,
      longitude: lng,
    },
  };
}
