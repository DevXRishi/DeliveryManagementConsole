import { apiRequest } from "./client.js";
import { ORDER_STATUSES } from "../utils/statusConfig.js";

export async function listOrders(
  { status, signal } = {},
  request = apiRequest
) {
  let path = "/api/orders";

  if (status && status !== "all") {
    if (!ORDER_STATUSES.includes(status)) {
      throw new Error(`Unsupported order status filter: ${status}`);
    }
    const query = new URLSearchParams({ status });
    path = `/api/orders?${query.toString()}`;
  }

  const data = await request(path, {
    method: "GET",
    signal,
  });

  if (!Array.isArray(data?.orders)) {
    throw new Error("Invalid orders response from server");
  }

  return data.orders;
}

export async function getOrderById(
  orderId,
  { signal } = {},
  request = apiRequest
) {
  const data = await request(`/api/orders/${encodeURIComponent(orderId)}`, {
    method: "GET",
    signal,
  });

  if (!data?.order) {
    throw new Error("Invalid order details response from server");
  }

  return data.order;
}

export async function createOrder(
  { storeId, customerName, customerLatitude, customerLongitude, amount },
  request = apiRequest
) {
  const data = await request("/api/orders", {
    method: "POST",
    body: {
      storeId,
      customerName,
      customerLatitude,
      customerLongitude,
      amount,
    },
  });

  if (!data?.order) {
    throw new Error("Invalid order creation response from server");
  }

  return data.order;
}

export async function acceptOrder(orderId, request = apiRequest) {
  const data = await request(
    `/api/orders/${encodeURIComponent(orderId)}/accept`,
    {
      method: "PATCH",
    }
  );

  if (!data?.order) {
    throw new Error("Invalid order accept response from server");
  }

  return {
    order: data.order,
    queuedForRider: Boolean(data.queuedForRider),
  };
}

export async function cancelOrder(
  orderId,
  cancelReason,
  request = apiRequest
) {
  const data = await request(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: "PATCH",
      body: { cancelReason },
    }
  );

  if (!data?.order) {
    throw new Error("Invalid order cancel response from server");
  }

  return data.order;
}
