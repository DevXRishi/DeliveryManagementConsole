import pool from "../config/db.js";
import { AppError } from "../utils/validators.js";

export const VALID_ORDER_STATUSES = [
  "placed",
  "accepted",
  "rider_assigned",
  "picked_up",
  "delivered",
  "cancelled",
];

const ORDER_SELECT_QUERY = `
  SELECT
    o.id,
    o.store_id,
    s.name AS store_name,
    s.address AS store_address,
    s.latitude AS store_latitude,
    s.longitude AS store_longitude,
    o.rider_id,
    ru.name AS rider_name,
    r.current_latitude AS rider_latitude,
    r.current_longitude AS rider_longitude,
    o.customer_name,
    o.customer_latitude,
    o.customer_longitude,
    o.amount,
    o.status,
    o.cancel_reason,
    o.created_at,
    o.accepted_at,
    o.assigned_at,
    o.picked_up_at,
    o.delivered_at,
    o.cancelled_at
  FROM orders o
  JOIN stores s ON s.id = o.store_id
  LEFT JOIN riders r ON r.id = o.rider_id
  LEFT JOIN users ru ON ru.id = r.user_id
`;

function toOrderDto(row, statusHistory) {
  const order = {
    id: row.id,
    storeId: row.store_id,
    store: {
      id: row.store_id,
      name: row.store_name,
      address: row.store_address,
      latitude: row.store_latitude,
      longitude: row.store_longitude,
    },
    riderId: row.rider_id,
    rider: row.rider_id
      ? {
          id: row.rider_id,
          name: row.rider_name,
          currentLatitude: row.rider_latitude,
          currentLongitude: row.rider_longitude,
        }
      : null,
    customerName: row.customer_name,
    customerLatitude: row.customer_latitude,
    customerLongitude: row.customer_longitude,
    amount: Number(row.amount),
    status: row.status,
    cancelReason: row.cancel_reason,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    assignedAt: row.assigned_at,
    pickedUpAt: row.picked_up_at,
    deliveredAt: row.delivered_at,
    cancelledAt: row.cancelled_at,
  };

  if (statusHistory !== undefined) {
    order.statusHistory = statusHistory;
  }

  return order;
}

export async function createOrder({
  storeId,
  customerName,
  customerLatitude,
  customerLongitude,
  amount,
  createdByUserId,
}) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const storeCheck = await client.query(
      "SELECT id FROM stores WHERE id = $1",
      [storeId]
    );

    if (storeCheck.rows.length === 0) {
      throw new AppError(404, "Store not found");
    }

    const insertResult = await client.query(
      `INSERT INTO orders (
         store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
       )
       VALUES ($1, NULL, $2, $3, $4, $5, 'placed')
       RETURNING id`,
      [storeId, customerName, customerLatitude, customerLongitude, amount]
    );

    const orderId = insertResult.rows[0].id;

    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
       VALUES ($1, NULL, 'placed', $2, 'Order placed')`,
      [orderId, createdByUserId]
    );

    const orderResult = await client.query(
      `${ORDER_SELECT_QUERY}
       WHERE o.id = $1`,
      [orderId]
    );

    await client.query("COMMIT");

    return toOrderDto(orderResult.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function listOrders({ status, riderId } = {}) {
  const conditions = [];
  const params = [];

  if (riderId !== undefined && riderId !== null) {
    params.push(riderId);
    conditions.push(`o.rider_id = $${params.length}`);
  }

  if (status) {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const result = await pool.query(
    `${ORDER_SELECT_QUERY}
     ${whereClause}
     ORDER BY o.created_at DESC, o.id DESC`,
    params
  );

  return result.rows.map((row) => toOrderDto(row));
}

export async function getOrderById(orderId) {
  const orderResult = await pool.query(
    `${ORDER_SELECT_QUERY}
     WHERE o.id = $1`,
    [orderId]
  );

  if (orderResult.rows.length === 0) {
    throw new AppError(404, "Order not found");
  }

  const historyResult = await pool.query(
    `SELECT id, from_status, to_status, changed_by, note, changed_at
     FROM order_status_history
     WHERE order_id = $1
     ORDER BY changed_at ASC, id ASC`,
    [orderId]
  );

  const statusHistory = historyResult.rows.map((entry) => ({
    id: entry.id,
    fromStatus: entry.from_status,
    toStatus: entry.to_status,
    changedBy: entry.changed_by,
    note: entry.note,
    changedAt: entry.changed_at,
  }));

  return toOrderDto(orderResult.rows[0], statusHistory);
}
