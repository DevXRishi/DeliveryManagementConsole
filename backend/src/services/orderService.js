import pool from "../config/db.js";
import { haversineDistanceMeters } from "../utils/geo.js";
import {
  AppError,
  parsePositiveInt,
  parseRequiredString,
} from "../utils/validators.js";

const MAX_ACTIVE_ORDERS_PER_RIDER = 2;
const CANCELLABLE_ORDER_STATUSES = ["placed", "accepted"];
export const DEFAULT_AUTO_CANCEL_REASON =
  "Automatically cancelled: not accepted within 2 minutes";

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

async function fetchOrderWithHistory(queryable, orderId) {
  const orderResult = await queryable.query(
    `${ORDER_SELECT_QUERY}
     WHERE o.id = $1`,
    [orderId]
  );

  if (orderResult.rows.length === 0) {
    throw new AppError(404, "Order not found");
  }

  const historyResult = await queryable.query(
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
  return fetchOrderWithHistory(pool, orderId);
}

export async function acceptOrder(orderId, adminUserId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const lockOrderResult = await client.query(
      `SELECT o.id, o.status, o.store_id,
              s.latitude AS store_latitude,
              s.longitude AS store_longitude
       FROM orders o
       JOIN stores s ON s.id = o.store_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [orderId]
    );

    if (lockOrderResult.rows.length === 0) {
      throw new AppError(404, "Order not found");
    }

    const targetOrder = lockOrderResult.rows[0];
    if (targetOrder.status !== "placed") {
      throw new AppError(
        409,
        `Order cannot be accepted in '${targetOrder.status}' status`
      );
    }

    await client.query(
      `UPDATE orders
       SET status = 'accepted', accepted_at = NOW()
       WHERE id = $1`,
      [orderId]
    );

    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
       VALUES ($1, 'placed', 'accepted', $2, 'Order accepted by admin')`,
      [orderId, adminUserId]
    );

    const ridersResult = await client.query(
      `SELECT r.id, r.current_latitude, r.current_longitude
       FROM riders r
       JOIN users u ON u.id = r.user_id
       WHERE r.is_online = TRUE
         AND u.is_active = TRUE
         AND u.role = 'rider'
       ORDER BY r.id ASC
       FOR UPDATE OF r`
    );

    let chosenRider = null;

    if (ridersResult.rows.length > 0) {
      const riderIds = ridersResult.rows.map((rider) => rider.id);
      const activeCountsResult = await client.query(
        `SELECT rider_id, COUNT(*)::int AS active_count
         FROM orders
         WHERE rider_id = ANY($1::int[])
           AND status IN ('rider_assigned', 'picked_up')
         GROUP BY rider_id`,
        [riderIds]
      );

      const activeCounts = new Map(
        activeCountsResult.rows.map((row) => [row.rider_id, row.active_count])
      );

      let bestDistance = Infinity;
      for (const rider of ridersResult.rows) {
        const activeCount = activeCounts.get(rider.id) ?? 0;
        if (activeCount >= MAX_ACTIVE_ORDERS_PER_RIDER) {
          continue;
        }

        const distance = haversineDistanceMeters(
          rider.current_latitude,
          rider.current_longitude,
          targetOrder.store_latitude,
          targetOrder.store_longitude
        );

        // ridersResult is ordered by r.id ASC, so strict < breaks ties by smallest rider ID
        if (distance < bestDistance) {
          bestDistance = distance;
          chosenRider = rider;
        }
      }
    }

    let queuedForRider = true;

    if (chosenRider) {
      await client.query(
        `UPDATE orders
         SET status = 'rider_assigned', rider_id = $1, assigned_at = NOW()
         WHERE id = $2`,
        [chosenRider.id, orderId]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
         VALUES ($1, 'accepted', 'rider_assigned', $2, 'Assigned to nearest available rider')`,
        [orderId, adminUserId]
      );

      queuedForRider = false;
    }

    const order = await fetchOrderWithHistory(client, orderId);

    await client.query("COMMIT");

    return { order, queuedForRider };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function cancelOrder(orderId, adminUserId, cancelReason) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const lockOrderResult = await client.query(
      `SELECT id, status
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId]
    );

    if (lockOrderResult.rows.length === 0) {
      throw new AppError(404, "Order not found");
    }

    const targetOrder = lockOrderResult.rows[0];
    if (!CANCELLABLE_ORDER_STATUSES.includes(targetOrder.status)) {
      throw new AppError(
        409,
        `Order cannot be cancelled in '${targetOrder.status}' status`
      );
    }

    await client.query(
      `UPDATE orders
       SET status = 'cancelled',
           cancel_reason = $1,
           cancelled_at = NOW(),
           rider_id = NULL
       WHERE id = $2`,
      [cancelReason, orderId]
    );

    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
       VALUES ($1, $2, 'cancelled', $3, $4)`,
      [orderId, targetOrder.status, adminUserId, cancelReason]
    );

    const order = await fetchOrderWithHistory(client, orderId);

    await client.query("COMMIT");

    return order;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function cancelExpiredPlacedOrders({
  timeoutSeconds = 120,
  batchSize = 50,
  cancelReason = DEFAULT_AUTO_CANCEL_REASON,
} = {}) {
  const validTimeoutSeconds = parsePositiveInt(
    timeoutSeconds,
    "timeoutSeconds"
  );
  const validBatchSize = parsePositiveInt(batchSize, "batchSize");
  const validReason = parseRequiredString(cancelReason, "cancelReason", 100);

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const cancelResult = await client.query(
      `WITH expired AS (
         SELECT id
         FROM orders
         WHERE status = 'placed'
           AND created_at <= NOW() - make_interval(secs => $1::int)
         ORDER BY created_at ASC, id ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       UPDATE orders o
       SET status = 'cancelled',
           cancel_reason = $3,
           cancelled_at = NOW(),
           rider_id = NULL
       FROM expired
       WHERE o.id = expired.id
         AND o.status = 'placed'
       RETURNING o.id, o.cancelled_at`,
      [validTimeoutSeconds, validBatchSize, validReason]
    );

    const cancelledRows = cancelResult.rows;

    if (cancelledRows.length > 0) {
      const orderIds = cancelledRows.map((row) => row.id);
      const cancelledTimestamps = cancelledRows.map((row) => row.cancelled_at);

      await client.query(
        `INSERT INTO order_status_history (
           order_id,
           from_status,
           to_status,
           changed_by,
           note,
           changed_at
         )
         SELECT
           t.order_id,
           'placed',
           'cancelled',
           NULL,
           $2,
           t.changed_at
         FROM UNNEST($1::int[], $3::timestamptz[]) AS t(order_id, changed_at)`,
        [orderIds, validReason, cancelledTimestamps]
      );
    }

    await client.query("COMMIT");

    return {
      cancelledCount: cancelledRows.length,
      cancelledOrderIds: cancelledRows.map((row) => row.id),
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
