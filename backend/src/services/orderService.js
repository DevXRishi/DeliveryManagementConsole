import pool from "../config/db.js";
import {
  emitOrderAccepted,
  emitOrderAssigned,
  emitOrderCancelled,
  emitOrderCreated,
  emitOrderDelivered,
  emitOrderPickedUp,
  emitRiderLocationUpdated,
} from "../realtime/socketEvents.js";
import {
  haversineDistanceMeters,
  stepTowardsCoordinate,
} from "../utils/geo.js";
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

    const order = toOrderDto(orderResult.rows[0]);
    emitOrderCreated(order);

    return order;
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

    const chosenRider = await findNearestAvailableRider(
      client,
      targetOrder.store_latitude,
      targetOrder.store_longitude
    );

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

    emitOrderAccepted({
      orderId: order.id,
      storeId: order.storeId,
      acceptedAt: order.acceptedAt,
    });
    if (!queuedForRider && order.riderId) {
      emitOrderAssigned({
        orderId: order.id,
        storeId: order.storeId,
        riderId: order.riderId,
        assignedAt: order.assignedAt,
      });
    }

    return { order, queuedForRider };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function findNearestAvailableRider(client, storeLatitude, storeLongitude) {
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

  if (ridersResult.rows.length === 0) {
    return null;
  }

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

  let chosenRider = null;
  let bestDistance = Infinity;

  for (const rider of ridersResult.rows) {
    const activeCount = activeCounts.get(rider.id) ?? 0;
    if (activeCount >= MAX_ACTIVE_ORDERS_PER_RIDER) {
      continue;
    }

    const distance = haversineDistanceMeters(
      rider.current_latitude,
      rider.current_longitude,
      storeLatitude,
      storeLongitude
    );

    // ridersResult is ordered by r.id ASC, so strict < breaks ties by smallest rider ID
    if (distance < bestDistance) {
      bestDistance = distance;
      chosenRider = rider;
    }
  }

  return chosenRider;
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

    emitOrderCancelled({
      orderId: order.id,
      storeId: order.storeId,
      fromStatus: targetOrder.status,
      cancelReason: order.cancelReason,
      cancelledAt: order.cancelledAt,
    });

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
       RETURNING o.id, o.store_id, o.cancelled_at`,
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

    for (const row of cancelledRows) {
      emitOrderCancelled({
        orderId: row.id,
        storeId: row.store_id,
        fromStatus: "placed",
        cancelReason: validReason,
        cancelledAt: row.cancelled_at,
      });
    }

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

async function advanceSingleRiderMovement(riderId, stepMeters, stepFn) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const riderResult = await client.query(
      `SELECT id, current_latitude, current_longitude
       FROM riders
       WHERE id = $1
       FOR UPDATE SKIP LOCKED`,
      [riderId]
    );

    if (riderResult.rows.length === 0) {
      await client.query("COMMIT");
      return { moved: false, transitionedTo: null };
    }

    const rider = riderResult.rows[0];

    const orderResult = await client.query(
      `SELECT o.id,
              o.store_id,
              o.status,
              o.customer_latitude,
              o.customer_longitude,
              s.latitude AS store_latitude,
              s.longitude AS store_longitude
       FROM orders o
       JOIN stores s ON s.id = o.store_id
       WHERE o.rider_id = $1
         AND o.status IN ('rider_assigned', 'picked_up')
       ORDER BY o.assigned_at ASC NULLS LAST, o.id ASC
       LIMIT 1
       FOR UPDATE OF o`,
      [riderId]
    );

    if (orderResult.rows.length === 0) {
      await client.query("COMMIT");
      return { moved: false, transitionedTo: null };
    }

    const targetOrder = orderResult.rows[0];
    const targetLat =
      targetOrder.status === "rider_assigned"
        ? targetOrder.store_latitude
        : targetOrder.customer_latitude;
    const targetLng =
      targetOrder.status === "rider_assigned"
        ? targetOrder.store_longitude
        : targetOrder.customer_longitude;

    const nextPosition = stepFn(
      rider.current_latitude,
      rider.current_longitude,
      targetLat,
      targetLng,
      stepMeters
    );

    const coordsChanged =
      nextPosition.latitude !== rider.current_latitude ||
      nextPosition.longitude !== rider.current_longitude;

    const riderUpdateRes = await client.query(
      `UPDATE riders
       SET current_latitude = $1,
           current_longitude = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING updated_at`,
      [nextPosition.latitude, nextPosition.longitude, riderId]
    );

    let transitionedTo = null;
    let pickedUpAt = null;
    let deliveredAt = null;

    if (nextPosition.arrived && targetOrder.status === "rider_assigned") {
      const pickupRes = await client.query(
        `UPDATE orders
         SET status = 'picked_up',
             picked_up_at = NOW()
         WHERE id = $1
           AND status = 'rider_assigned'
         RETURNING picked_up_at`,
        [targetOrder.id]
      );

      if (pickupRes.rows.length > 0) {
        pickedUpAt = pickupRes.rows[0].picked_up_at;
        await client.query(
          `INSERT INTO order_status_history (
             order_id, from_status, to_status, changed_by, note, changed_at
           )
           VALUES ($1, 'rider_assigned', 'picked_up', NULL, 'Rider arrived at store and picked up order', $2)`,
          [targetOrder.id, pickedUpAt]
        );
        transitionedTo = "picked_up";
      }
    } else if (nextPosition.arrived && targetOrder.status === "picked_up") {
      const deliveredRes = await client.query(
        `UPDATE orders
         SET status = 'delivered',
             delivered_at = NOW()
         WHERE id = $1
           AND status = 'picked_up'
         RETURNING delivered_at`,
        [targetOrder.id]
      );

      if (deliveredRes.rows.length > 0) {
        deliveredAt = deliveredRes.rows[0].delivered_at;
        await client.query(
          `INSERT INTO order_status_history (
             order_id, from_status, to_status, changed_by, note, changed_at
           )
           VALUES ($1, 'picked_up', 'delivered', NULL, 'Order delivered to customer', $2)`,
          [targetOrder.id, deliveredAt]
        );
        transitionedTo = "delivered";
      }
    }

    await client.query("COMMIT");

    if (coordsChanged) {
      emitRiderLocationUpdated({
        riderId,
        currentLatitude: nextPosition.latitude,
        currentLongitude: nextPosition.longitude,
        updatedAt: riderUpdateRes.rows[0]?.updated_at || new Date().toISOString(),
      });
    }

    if (transitionedTo === "picked_up") {
      emitOrderPickedUp({
        orderId: targetOrder.id,
        storeId: targetOrder.store_id,
        riderId,
        pickedUpAt,
      });
    } else if (transitionedTo === "delivered") {
      emitOrderDelivered({
        orderId: targetOrder.id,
        storeId: targetOrder.store_id,
        riderId,
        deliveredAt,
      });
    }

    return { moved: true, transitionedTo };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function advanceActiveRidersMovement({
  stepMeters = 6.94,
  stepFn = stepTowardsCoordinate,
} = {}) {
  if (
    typeof stepMeters !== "number" ||
    !Number.isFinite(stepMeters) ||
    stepMeters <= 0
  ) {
    throw new AppError(400, "stepMeters must be a positive finite number");
  }

  const candidatesRes = await pool.query(
    `SELECT DISTINCT rider_id
     FROM orders
     WHERE rider_id IS NOT NULL
       AND status IN ('rider_assigned', 'picked_up')
     ORDER BY rider_id ASC`
  );

  let movedRiders = 0;
  let pickedUpCount = 0;
  let deliveredCount = 0;
  const failedRiderIds = [];

  for (const row of candidatesRes.rows) {
    try {
      const outcome = await advanceSingleRiderMovement(
        row.rider_id,
        stepMeters,
        stepFn
      );
      if (outcome.moved) {
        movedRiders += 1;
      }
      if (outcome.transitionedTo === "picked_up") {
        pickedUpCount += 1;
      } else if (outcome.transitionedTo === "delivered") {
        deliveredCount += 1;
      }
    } catch (error) {
      failedRiderIds.push(row.rider_id);
      console.error(
        `Rider movement failed for rider ${row.rider_id}:`,
        error.message || error.code || "Unknown error"
      );
    }
  }

  return {
    movedRiders,
    pickedUpCount,
    deliveredCount,
    failedRiderIds,
  };
}

async function assignSingleQueuedOrder(orderId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query(
      `SELECT o.id,
              o.store_id,
              o.status,
              s.latitude AS store_latitude,
              s.longitude AS store_longitude
       FROM orders o
       JOIN stores s ON s.id = o.store_id
       WHERE o.id = $1
       FOR UPDATE OF o SKIP LOCKED`,
      [orderId]
    );

    if (orderResult.rows.length === 0) {
      await client.query("COMMIT");
      return { assigned: false, noCapacity: false };
    }

    const queuedOrder = orderResult.rows[0];
    if (queuedOrder.status !== "accepted") {
      await client.query("COMMIT");
      return { assigned: false, noCapacity: false };
    }

    const chosenRider = await findNearestAvailableRider(
      client,
      queuedOrder.store_latitude,
      queuedOrder.store_longitude
    );

    if (!chosenRider) {
      await client.query("COMMIT");
      return { assigned: false, noCapacity: true };
    }

    const assignRes = await client.query(
      `UPDATE orders
       SET status = 'rider_assigned',
           rider_id = $1,
           assigned_at = NOW()
       WHERE id = $2
         AND status = 'accepted'
       RETURNING assigned_at`,
      [chosenRider.id, orderId]
    );

    if (assignRes.rows.length > 0) {
      await client.query(
        `INSERT INTO order_status_history (
           order_id, from_status, to_status, changed_by, note, changed_at
         )
         VALUES ($1, 'accepted', 'rider_assigned', NULL, 'Assigned queued order to nearest available rider', $2)`,
        [orderId, assignRes.rows[0].assigned_at]
      );
    }

    await client.query("COMMIT");

    if (assignRes.rows.length > 0) {
      emitOrderAssigned({
        orderId,
        storeId: queuedOrder.store_id,
        riderId: chosenRider.id,
        assignedAt: assignRes.rows[0].assigned_at,
      });
    }

    return { assigned: assignRes.rows.length > 0, noCapacity: false };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function assignQueuedAcceptedOrders({ batchSize = 20 } = {}) {
  const validBatchSize = parsePositiveInt(batchSize, "batchSize");

  const queueRes = await pool.query(
    `SELECT id
     FROM orders
     WHERE status = 'accepted'
     ORDER BY accepted_at ASC NULLS LAST, id ASC
     LIMIT $1`,
    [validBatchSize]
  );

  const assignedOrderIds = [];

  for (const row of queueRes.rows) {
    try {
      const outcome = await assignSingleQueuedOrder(row.id);
      if (outcome.assigned) {
        assignedOrderIds.push(row.id);
      }
      if (outcome.noCapacity) {
        break;
      }
    } catch (error) {
      console.error(
        `Queued dispatch failed for order ${row.id}:`,
        error.message || error.code || "Unknown error"
      );
    }
  }

  return {
    assignedCount: assignedOrderIds.length,
    assignedOrderIds,
  };
}
