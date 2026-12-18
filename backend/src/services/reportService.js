import pool from "../config/db.js";

const ORDER_STATUS_KEYS = [
  "placed",
  "accepted",
  "rider_assigned",
  "picked_up",
  "delivered",
  "cancelled",
];

function buildCreatedAtFilter(columnSql, { fromBound, toBound, toExclusive }) {
  const clauses = [];
  const params = [];

  if (fromBound) {
    params.push(fromBound);
    clauses.push(`${columnSql} >= $${params.length}`);
  }

  if (toBound) {
    params.push(toBound);
    const op = toExclusive ? "<" : "<=";
    clauses.push(`${columnSql} ${op} $${params.length}`);
  }

  return { clauses, params };
}

export async function getReportSummary({
  fromRaw = null,
  toRaw = null,
  fromBound = null,
  toBound = null,
  toExclusive = false,
} = {}) {
  const summaryFilter = buildCreatedAtFilter("created_at", {
    fromBound,
    toBound,
    toExclusive,
  });
  const summaryWhere =
    summaryFilter.clauses.length > 0
      ? `WHERE ${summaryFilter.clauses.join(" AND ")}`
      : "";

  const riderOrderFilter = buildCreatedAtFilter("o.created_at", {
    fromBound,
    toBound,
    toExclusive,
  });
  const riderJoinCondition =
    riderOrderFilter.clauses.length > 0
      ? `AND ${riderOrderFilter.clauses.join(" AND ")}`
      : "";

  const [summaryResult, ridersResult, dailyResult] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*)::int AS total_orders,
         COUNT(*) FILTER (WHERE status = 'placed')::int AS placed_count,
         COUNT(*) FILTER (WHERE status = 'accepted')::int AS accepted_count,
         COUNT(*) FILTER (WHERE status = 'rider_assigned')::int AS rider_assigned_count,
         COUNT(*) FILTER (WHERE status = 'picked_up')::int AS picked_up_count,
         COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered_count,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
         COUNT(*) FILTER (
           WHERE status = 'delivered'
             AND delivered_at IS NOT NULL
             AND created_at IS NOT NULL
             AND delivered_at >= created_at
         )::int AS valid_delivered_count,
         ROUND(
           AVG(EXTRACT(EPOCH FROM (delivered_at - created_at)) / 60.0)
           FILTER (
             WHERE status = 'delivered'
               AND delivered_at IS NOT NULL
               AND created_at IS NOT NULL
               AND delivered_at >= created_at
           )::numeric,
           2
         )::double precision AS average_delivery_minutes
       FROM orders
       ${summaryWhere}`,
      summaryFilter.params
    ),
    pool.query(
      `SELECT
         r.id AS rider_id,
         u.name AS rider_name,
         u.email AS rider_email,
         u.is_active AS is_active,
         r.is_online AS is_online,
         COUNT(o.id)::int AS total_assigned_orders,
         COUNT(o.id) FILTER (WHERE o.status = 'delivered')::int AS delivered_orders,
         COUNT(o.id) FILTER (WHERE o.status IN ('rider_assigned', 'picked_up'))::int AS active_orders
       FROM riders r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN orders o
         ON o.rider_id = r.id
         ${riderJoinCondition}
       GROUP BY r.id, u.name, u.email, u.is_active, r.is_online
       ORDER BY delivered_orders DESC, total_assigned_orders DESC, r.id ASC`,
      riderOrderFilter.params
    ),
    pool.query(
      `SELECT
         TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
         COUNT(*)::int AS total_orders,
         COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered_orders,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders
       FROM orders
       ${summaryWhere}
       GROUP BY DATE_TRUNC('day', created_at AT TIME ZONE 'UTC')
       ORDER BY DATE_TRUNC('day', created_at AT TIME ZONE 'UTC') ASC`,
      summaryFilter.params
    ),
  ]);

  const row = summaryResult.rows[0] || {};
  const totalOrders = Number(row.total_orders || 0);
  const deliveredCount = Number(row.delivered_count || 0);
  const cancelledCount = Number(row.cancelled_count || 0);
  const validDeliveredCount = Number(row.valid_delivered_count || 0);

  const statusBreakdown = {
    placed: Number(row.placed_count || 0),
    accepted: Number(row.accepted_count || 0),
    rider_assigned: Number(row.rider_assigned_count || 0),
    picked_up: Number(row.picked_up_count || 0),
    delivered: deliveredCount,
    cancelled: cancelledCount,
  };

  for (const key of ORDER_STATUS_KEYS) {
    if (typeof statusBreakdown[key] !== "number") {
      statusBreakdown[key] = 0;
    }
  }

  const cancellationRatePercent =
    totalOrders > 0
      ? Math.round((cancelledCount / totalOrders) * 10000) / 100
      : 0;

  return {
    filters: {
      from: fromRaw,
      to: toRaw,
    },
    totals: {
      totalOrders,
      deliveredOrders: deliveredCount,
      cancelledOrders: cancelledCount,
    },
    averageDeliveryTime: {
      averageMinutes:
        validDeliveredCount > 0 && row.average_delivery_minutes !== null
          ? Number(row.average_delivery_minutes)
          : null,
      unit: "minutes",
      sampleSize: validDeliveredCount,
    },
    cancellationRate: {
      ratePercent: cancellationRatePercent,
      cancelledCount,
      totalOrders,
    },
    statusBreakdown,
    ordersPerRider: ridersResult.rows.map((rider) => ({
      riderId: rider.rider_id,
      name: rider.rider_name,
      email: rider.rider_email,
      isActive: rider.is_active,
      isOnline: rider.is_online,
      deliveredOrders: Number(rider.delivered_orders || 0),
      activeOrders: Number(rider.active_orders || 0),
      totalAssignedOrders: Number(rider.total_assigned_orders || 0),
    })),
    dailyOrderTrend: dailyResult.rows.map((entry) => ({
      date: entry.date,
      totalOrders: Number(entry.total_orders || 0),
      deliveredOrders: Number(entry.delivered_orders || 0),
      cancelledOrders: Number(entry.cancelled_orders || 0),
    })),
  };
}
