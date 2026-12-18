import pool from "../config/db.js";
import { emitRiderAvailabilityChanged } from "../realtime/socketEvents.js";
import { AppError } from "../utils/validators.js";

const RIDER_SELECT_QUERY = `
  SELECT
    r.id AS rider_id,
    u.id AS user_id,
    u.name,
    u.email,
    u.is_active,
    r.is_online,
    r.current_latitude,
    r.current_longitude,
    r.updated_at,
    COUNT(o.id)::int AS active_order_count
  FROM riders r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN orders o
    ON o.rider_id = r.id
   AND o.status IN ('rider_assigned', 'picked_up')
`;

const RIDER_GROUP_BY = `
  GROUP BY
    r.id,
    u.id,
    u.name,
    u.email,
    u.is_active,
    r.is_online,
    r.current_latitude,
    r.current_longitude,
    r.updated_at
`;

function toRiderDto(row) {
  return {
    riderId: row.rider_id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    isActive: row.is_active,
    isOnline: row.is_online,
    currentLatitude: row.current_latitude,
    currentLongitude: row.current_longitude,
    activeOrderCount: row.active_order_count,
    updatedAt: row.updated_at,
  };
}

export async function listRiders() {
  const result = await pool.query(
    `${RIDER_SELECT_QUERY}
     ${RIDER_GROUP_BY}
     ORDER BY r.id ASC`
  );

  return result.rows.map(toRiderDto);
}

export async function getRiderById(riderId) {
  const result = await pool.query(
    `${RIDER_SELECT_QUERY}
     WHERE r.id = $1
     ${RIDER_GROUP_BY}`,
    [riderId]
  );

  if (result.rows.length === 0) {
    throw new AppError(404, "Rider not found");
  }

  return toRiderDto(result.rows[0]);
}

export async function updateRiderAvailability(riderId, isOnline) {
  const client = await pool.connect();
  let wasOnline;

  try {
    await client.query("BEGIN");

    const prevResult = await client.query(
      `SELECT is_online
       FROM riders
       WHERE id = $1
       FOR UPDATE`,
      [riderId]
    );

    if (prevResult.rows.length === 0) {
      throw new AppError(404, "Rider not found");
    }

    wasOnline = prevResult.rows[0].is_online;

    await client.query(
      `UPDATE riders
       SET is_online = $1, updated_at = NOW()
       WHERE id = $2`,
      [isOnline, riderId]
    );

    const riderResult = await client.query(
      `${RIDER_SELECT_QUERY}
       WHERE r.id = $1
       ${RIDER_GROUP_BY}`,
      [riderId]
    );

    await client.query("COMMIT");

    const rider = toRiderDto(riderResult.rows[0]);

    if (wasOnline !== rider.isOnline) {
      emitRiderAvailabilityChanged({
        riderId: rider.riderId,
        isOnline: rider.isOnline,
        activeOrderCount: rider.activeOrderCount,
        updatedAt: rider.updatedAt,
      });
    }

    return rider;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
