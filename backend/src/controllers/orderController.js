import {
  VALID_ORDER_STATUSES,
  acceptOrder,
  cancelOrder,
  createOrder,
  getOrderById,
  listOrders,
} from "../services/orderService.js";
import {
  AppError,
  parseCoordinate,
  parsePositiveAmount,
  parsePositiveInt,
  parseRequiredString,
} from "../utils/validators.js";

export async function createOrderHandler(req, res) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new AppError(400, "Request body must be a JSON object");
  }

  const storeId = parsePositiveInt(req.body.storeId, "storeId");
  const customerName = parseRequiredString(
    req.body.customerName,
    "customerName",
    100
  );
  const customerLatitude = parseCoordinate(
    req.body.customerLatitude,
    -90,
    90,
    "customerLatitude"
  );
  const customerLongitude = parseCoordinate(
    req.body.customerLongitude,
    -180,
    180,
    "customerLongitude"
  );
  const amount = parsePositiveAmount(req.body.amount, "amount");

  const order = await createOrder({
    storeId,
    customerName,
    customerLatitude,
    customerLongitude,
    amount,
    createdByUserId: req.user.id,
  });

  res.status(201).json({
    success: true,
    order,
  });
}

export async function listOrdersHandler(req, res) {
  let statusFilter;

  if (req.query.status !== undefined) {
    if (
      typeof req.query.status !== "string" ||
      !VALID_ORDER_STATUSES.includes(req.query.status)
    ) {
      throw new AppError(
        400,
        `status must be one of: ${VALID_ORDER_STATUSES.join(", ")}`
      );
    }
    statusFilter = req.query.status;
  }

  let riderId;
  if (req.user.role === "rider") {
    if (!req.user.riderId) {
      throw new AppError(403, "Rider profile is not configured");
    }
    riderId = req.user.riderId;
  }

  const orders = await listOrders({
    status: statusFilter,
    riderId,
  });

  res.status(200).json({
    success: true,
    orders,
  });
}

export async function getOrderByIdHandler(req, res) {
  const orderId = parsePositiveInt(req.params.id, "orderId");
  const order = await getOrderById(orderId);

  if (
    req.user.role === "rider" &&
    (!req.user.riderId || order.riderId !== req.user.riderId)
  ) {
    throw new AppError(
      403,
      "Forbidden: riders can only view their own assigned orders"
    );
  }

  res.status(200).json({
    success: true,
    order,
  });
}

export async function acceptOrderHandler(req, res) {
  const orderId = parsePositiveInt(req.params.id, "orderId");
  const { order, queuedForRider } = await acceptOrder(orderId, req.user.id);

  res.status(200).json({
    success: true,
    queuedForRider,
    order,
  });
}

export async function cancelOrderHandler(req, res) {
  const orderId = parsePositiveInt(req.params.id, "orderId");

  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new AppError(400, "Request body must be a JSON object");
  }

  const cancelReason = parseRequiredString(
    req.body.cancelReason,
    "cancelReason",
    100
  );

  const order = await cancelOrder(orderId, req.user.id, cancelReason);

  res.status(200).json({
    success: true,
    order,
  });
}
