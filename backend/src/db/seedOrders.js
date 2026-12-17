import { pathToFileURL } from "node:url";
import pool from "../config/db.js";
import {
  parseCoordinate,
  parsePositiveAmount,
  parseRequiredString,
} from "../utils/validators.js";

const EXPECTED_LOCAL_DB = "delivery_management_db";
const ADVISORY_LOCK_KEY = 9042001;
const MAX_ACTIVE_ORDERS_PER_RIDER = 2;
const MIN_STORES_REQUIRED = 5;
const MIN_ONLINE_RIDERS_REQUIRED = 8;

const STATUS_DISTRIBUTION = [
  { status: "placed", count: 30 },
  { status: "accepted", count: 20 },
  { status: "rider_assigned", count: 8 },
  { status: "picked_up", count: 6 },
  { status: "delivered", count: 126 },
  { status: "cancelled", count: 10 },
];

const FIRST_NAMES = [
  "Aarav",
  "Ananya",
  "Siddharth",
  "Prachi",
  "Rohan",
  "Sneha",
  "Vikram",
  "Neha",
  "Aditya",
  "Pooja",
  "Kunal",
  "Ishita",
  "Nikhil",
  "Tanvi",
  "Omkar",
  "Shreya",
  "Pranav",
  "Rutuja",
  "Harshal",
  "Meera",
];

const LAST_NAMES = [
  "Deshmukh",
  "Kulkarni",
  "Joshi",
  "Patil",
  "Meshram",
  "Wankhede",
  "Gadkari",
  "Bawankar",
  "Nagrale",
  "Bhoyar",
  "Pande",
  "Chaudhari",
  "Saoji",
];

const CUSTOMER_OFFSETS = [
  { dLat: 0.0064, dLng: 0.0052 },
  { dLat: -0.0078, dLng: 0.0085 },
  { dLat: 0.0112, dLng: -0.0069 },
  { dLat: -0.0094, dLng: -0.0108 },
  { dLat: 0.0145, dLng: 0.0041 },
  { dLat: -0.0053, dLng: 0.0132 },
  { dLat: 0.0081, dLng: -0.0124 },
  { dLat: -0.0136, dLng: 0.0037 },
  { dLat: 0.0048, dLng: 0.0096 },
  { dLat: -0.0111, dLng: -0.0059 },
  { dLat: 0.0162, dLng: -0.0083 },
  { dLat: -0.0069, dLng: -0.0141 },
];

function formatSeedMarker(sequenceNumber) {
  return `Seeded demo order #${String(sequenceNumber).padStart(3, "0")}`;
}

function buildStatusPlan() {
  const plan = [];
  for (const bucket of STATUS_DISTRIBUTION) {
    for (let i = 0; i < bucket.count; i += 1) {
      plan.push({ status: bucket.status, bucketIndex: i });
    }
  }
  return plan;
}

function buildTimestampsAndHistory({
  status,
  bucketIndex,
  marker,
  adminId,
  nowMs,
}) {
  if (status === "placed") {
    // Keep all 30 placed orders under 2 minutes old so they stay eligible for live testing
    const createdMs = nowMs - (5_000 + bucketIndex * 2_000);
    const createdAt = new Date(createdMs);
    return {
      cancelReason: null,
      createdAt,
      acceptedAt: null,
      assignedAt: null,
      pickedUpAt: null,
      deliveredAt: null,
      cancelledAt: null,
      history: [
        {
          fromStatus: null,
          toStatus: "placed",
          changedBy: adminId,
          note: marker,
          changedAt: createdAt,
        },
      ],
    };
  }

  if (status === "accepted") {
    const createdMs = nowMs - (4 + bucketIndex) * 60_000;
    const acceptedMs = createdMs + 45_000;
    const createdAt = new Date(createdMs);
    const acceptedAt = new Date(acceptedMs);
    return {
      cancelReason: null,
      createdAt,
      acceptedAt,
      assignedAt: null,
      pickedUpAt: null,
      deliveredAt: null,
      cancelledAt: null,
      history: [
        {
          fromStatus: null,
          toStatus: "placed",
          changedBy: adminId,
          note: marker,
          changedAt: createdAt,
        },
        {
          fromStatus: "placed",
          toStatus: "accepted",
          changedBy: adminId,
          note: "Order accepted by admin",
          changedAt: acceptedAt,
        },
      ],
    };
  }

  if (status === "rider_assigned") {
    const createdMs = nowMs - (6 + bucketIndex * 2) * 60_000;
    const acceptedMs = createdMs + 30_000;
    const assignedMs = acceptedMs + 10_000;
    const createdAt = new Date(createdMs);
    const acceptedAt = new Date(acceptedMs);
    const assignedAt = new Date(assignedMs);
    return {
      cancelReason: null,
      createdAt,
      acceptedAt,
      assignedAt,
      pickedUpAt: null,
      deliveredAt: null,
      cancelledAt: null,
      history: [
        {
          fromStatus: null,
          toStatus: "placed",
          changedBy: adminId,
          note: marker,
          changedAt: createdAt,
        },
        {
          fromStatus: "placed",
          toStatus: "accepted",
          changedBy: adminId,
          note: "Order accepted by admin",
          changedAt: acceptedAt,
        },
        {
          fromStatus: "accepted",
          toStatus: "rider_assigned",
          changedBy: adminId,
          note: "Assigned to nearest available rider",
          changedAt: assignedAt,
        },
      ],
    };
  }

  if (status === "picked_up") {
    const createdMs = nowMs - (10 + bucketIndex * 3) * 60_000;
    const acceptedMs = createdMs + 30_000;
    const assignedMs = acceptedMs + 10_000;
    const pickedUpMs = assignedMs + 180_000;
    const createdAt = new Date(createdMs);
    const acceptedAt = new Date(acceptedMs);
    const assignedAt = new Date(assignedMs);
    const pickedUpAt = new Date(pickedUpMs);
    return {
      cancelReason: null,
      createdAt,
      acceptedAt,
      assignedAt,
      pickedUpAt,
      deliveredAt: null,
      cancelledAt: null,
      history: [
        {
          fromStatus: null,
          toStatus: "placed",
          changedBy: adminId,
          note: marker,
          changedAt: createdAt,
        },
        {
          fromStatus: "placed",
          toStatus: "accepted",
          changedBy: adminId,
          note: "Order accepted by admin",
          changedAt: acceptedAt,
        },
        {
          fromStatus: "accepted",
          toStatus: "rider_assigned",
          changedBy: adminId,
          note: "Assigned to nearest available rider",
          changedAt: assignedAt,
        },
        {
          fromStatus: "rider_assigned",
          toStatus: "picked_up",
          changedBy: null,
          note: "Rider arrived at store and picked up order",
          changedAt: pickedUpAt,
        },
      ],
    };
  }

  if (status === "delivered") {
    const createdMs = nowMs - (60 + bucketIndex * 95) * 60_000;
    const acceptedMs = createdMs + 45_000;
    const assignedMs = acceptedMs + 15_000;
    const pickedUpMs = assignedMs + 240_000;
    const deliveredMs = pickedUpMs + 420_000;
    const createdAt = new Date(createdMs);
    const acceptedAt = new Date(acceptedMs);
    const assignedAt = new Date(assignedMs);
    const pickedUpAt = new Date(pickedUpMs);
    const deliveredAt = new Date(deliveredMs);
    return {
      cancelReason: null,
      createdAt,
      acceptedAt,
      assignedAt,
      pickedUpAt,
      deliveredAt,
      cancelledAt: null,
      history: [
        {
          fromStatus: null,
          toStatus: "placed",
          changedBy: adminId,
          note: marker,
          changedAt: createdAt,
        },
        {
          fromStatus: "placed",
          toStatus: "accepted",
          changedBy: adminId,
          note: "Order accepted by admin",
          changedAt: acceptedAt,
        },
        {
          fromStatus: "accepted",
          toStatus: "rider_assigned",
          changedBy: adminId,
          note: "Assigned to nearest available rider",
          changedAt: assignedAt,
        },
        {
          fromStatus: "rider_assigned",
          toStatus: "picked_up",
          changedBy: null,
          note: "Rider arrived at store and picked up order",
          changedAt: pickedUpAt,
        },
        {
          fromStatus: "picked_up",
          toStatus: "delivered",
          changedBy: null,
          note: "Order delivered to customer",
          changedAt: deliveredAt,
        },
      ],
    };
  }

  // Cancelled: split evenly between 2-minute timeout and admin cancellation after acceptance
  const createdMs = nowMs - (120 + bucketIndex * 180) * 60_000;
  const createdAt = new Date(createdMs);

  if (bucketIndex % 2 === 0) {
    const cancelReason =
      "Automatically cancelled after 2 minutes without acceptance";
    const cancelledAt = new Date(createdMs + 121_000);
    return {
      cancelReason,
      createdAt,
      acceptedAt: null,
      assignedAt: null,
      pickedUpAt: null,
      deliveredAt: null,
      cancelledAt,
      history: [
        {
          fromStatus: null,
          toStatus: "placed",
          changedBy: adminId,
          note: marker,
          changedAt: createdAt,
        },
        {
          fromStatus: "placed",
          toStatus: "cancelled",
          changedBy: null,
          note: cancelReason,
          changedAt: cancelledAt,
        },
      ],
    };
  }

  const cancelReason = "Cancelled by admin before dispatch";
  const acceptedAt = new Date(createdMs + 45_000);
  const cancelledAt = new Date(createdMs + 135_000);
  return {
    cancelReason,
    createdAt,
    acceptedAt,
    assignedAt: null,
    pickedUpAt: null,
    deliveredAt: null,
    cancelledAt,
    history: [
      {
        fromStatus: null,
        toStatus: "placed",
        changedBy: adminId,
        note: marker,
        changedAt: createdAt,
      },
      {
        fromStatus: "placed",
        toStatus: "accepted",
        changedBy: adminId,
        note: "Order accepted by admin",
        changedAt: acceptedAt,
      },
      {
        fromStatus: "accepted",
        toStatus: "cancelled",
        changedBy: adminId,
        note: cancelReason,
        changedAt: cancelledAt,
      },
    ],
  };
}

function allocateActiveRider(onlineRiders, activeSlotsLeft, nextIndexRef) {
  const totalOnline = onlineRiders.length;
  for (let attempt = 0; attempt < totalOnline; attempt += 1) {
    const idx = (nextIndexRef.value + attempt) % totalOnline;
    const rider = onlineRiders[idx];
    if (activeSlotsLeft.get(rider.id) > 0) {
      activeSlotsLeft.set(rider.id, activeSlotsLeft.get(rider.id) - 1);
      nextIndexRef.value = (idx + 1) % totalOnline;
      return rider.id;
    }
  }

  throw new Error(
    "Insufficient active capacity among online riders for seeded active orders"
  );
}

export function validateOrderSeedEnv(env = process.env) {
  if (env.TEST_DB_NAME && env.TEST_DB_NAME.trim() !== "") {
    throw new Error(
      "Refusing to seed demo orders when TEST_DB_NAME is set."
    );
  }

  if (env.NODE_ENV === "production" && env.ALLOW_PROD_SEED !== "true") {
    throw new Error(
      "Refusing to seed demo orders in production mode unless ALLOW_PROD_SEED=true is explicitly set."
    );
  }
}

export function validateOrderSeedDatabase(env = process.env, connectedDb) {
  if (env.NODE_ENV !== "production" && connectedDb !== EXPECTED_LOCAL_DB) {
    throw new Error(
      `Refusing to seed orders on unexpected database "${connectedDb}". Expected "${EXPECTED_LOCAL_DB}".`
    );
  }
}

export async function seedOrders() {
  validateOrderSeedEnv(process.env);

  let client;

  try {
    client = await pool.connect();

    const dbCheck = await client.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;

    validateOrderSeedDatabase(process.env, connectedDb);

    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK_KEY]);

    const adminRes = await client.query(
      `SELECT id
       FROM users
       WHERE role = 'admin' AND is_active = TRUE
       ORDER BY id ASC
       LIMIT 1`
    );
    if (adminRes.rows.length === 0) {
      throw new Error("Prerequisite failed: at least one active admin user is required.");
    }
    const adminId = adminRes.rows[0].id;

    const storesRes = await client.query(
      `SELECT id, latitude, longitude
       FROM stores
       ORDER BY id ASC`
    );
    if (storesRes.rows.length < MIN_STORES_REQUIRED) {
      throw new Error(
        `Prerequisite failed: at least ${MIN_STORES_REQUIRED} stores are required (found ${storesRes.rows.length}).`
      );
    }
    const stores = storesRes.rows.map((store) => ({
      id: store.id,
      latitude: parseCoordinate(store.latitude, -90, 90, "store.latitude"),
      longitude: parseCoordinate(store.longitude, -180, 180, "store.longitude"),
    }));

    const ridersRes = await client.query(
      `SELECT r.id, r.is_online, r.current_latitude, r.current_longitude
       FROM riders r
       JOIN users u ON u.id = r.user_id
       WHERE u.role = 'rider' AND u.is_active = TRUE
       ORDER BY r.id ASC
       FOR UPDATE OF r`
    );
    const activeRiders = ridersRes.rows.map((rider) => {
      parseCoordinate(rider.current_latitude, -90, 90, "rider.current_latitude");
      parseCoordinate(
        rider.current_longitude,
        -180,
        180,
        "rider.current_longitude"
      );
      return rider;
    });
    const onlineRiders = activeRiders.filter((rider) => rider.is_online);

    if (onlineRiders.length < MIN_ONLINE_RIDERS_REQUIRED) {
      throw new Error(
        `Prerequisite failed: at least ${MIN_ONLINE_RIDERS_REQUIRED} online active riders are required (found ${onlineRiders.length}).`
      );
    }

    const existingMarkersRes = await client.query(
      `SELECT note, COUNT(*)::int AS cnt
       FROM order_status_history
       WHERE from_status IS NULL
         AND note LIKE 'Seeded demo order #%'
       GROUP BY note`
    );
    const existingMarkers = new Set();
    for (const row of existingMarkersRes.rows) {
      if (row.cnt > 1) {
        throw new Error(
          `Integrity check failed: duplicate records found for marker "${row.note}".`
        );
      }
      existingMarkers.add(row.note);
    }

    const onlineRiderIds = onlineRiders.map((rider) => rider.id);
    const activeCountRes = await client.query(
      `SELECT rider_id, COUNT(*)::int AS active_count
       FROM orders
       WHERE rider_id = ANY($1::int[])
         AND status IN ('rider_assigned', 'picked_up')
       GROUP BY rider_id`,
      [onlineRiderIds]
    );
    const existingActiveByRider = new Map(
      activeCountRes.rows.map((row) => [row.rider_id, row.active_count])
    );

    const activeSlotsLeft = new Map();
    let totalAvailableSlots = 0;
    for (const rider of onlineRiders) {
      const used = existingActiveByRider.get(rider.id) ?? 0;
      const free = Math.max(0, MAX_ACTIVE_ORDERS_PER_RIDER - used);
      activeSlotsLeft.set(rider.id, free);
      totalAvailableSlots += free;
    }

    const statusPlan = buildStatusPlan();
    const missingActiveCount = statusPlan.filter((entry, idx) => {
      const marker = formatSeedMarker(idx + 1);
      if (existingMarkers.has(marker)) {
        return false;
      }
      return entry.status === "rider_assigned" || entry.status === "picked_up";
    }).length;

    if (totalAvailableSlots < missingActiveCount) {
      throw new Error(
        `Insufficient rider capacity: need ${missingActiveCount} active slots, only ${totalAvailableSlots} available across ${onlineRiders.length} online riders.`
      );
    }

    const nowMs = Date.now();
    const nextOnlineCursor = { value: 0 };
    let nextDeliveredCursor = 0;
    let createdCount = 0;
    let skippedCount = 0;
    const createdByStatus = {};

    for (let i = 0; i < statusPlan.length; i += 1) {
      const sequenceNumber = i + 1;
      const marker = formatSeedMarker(sequenceNumber);

      if (existingMarkers.has(marker)) {
        skippedCount += 1;
        continue;
      }

      const { status, bucketIndex } = statusPlan[i];
      const store = stores[i % stores.length];
      const firstName = FIRST_NAMES[i % FIRST_NAMES.length];
      const lastName =
        LAST_NAMES[(i * 3 + Math.floor(i / FIRST_NAMES.length)) % LAST_NAMES.length];
      const customerName = parseRequiredString(
        `${firstName} ${lastName}`,
        "customerName",
        100
      );

      const offset = CUSTOMER_OFFSETS[i % CUSTOMER_OFFSETS.length];
      const jitter = ((i % 7) - 3) * 0.0007;
      const customerLatitude = parseCoordinate(
        Number((store.latitude + offset.dLat + jitter).toFixed(6)),
        -90,
        90,
        "customerLatitude"
      );
      const customerLongitude = parseCoordinate(
        Number((store.longitude + offset.dLng - jitter).toFixed(6)),
        -180,
        180,
        "customerLongitude"
      );

      const amount = parsePositiveAmount(
        145 + ((i * 43) % 1180) + (i % 5) * 0.5,
        "amount"
      );

      let riderId = null;
      if (status === "rider_assigned" || status === "picked_up") {
        riderId = allocateActiveRider(
          onlineRiders,
          activeSlotsLeft,
          nextOnlineCursor
        );
      } else if (status === "delivered") {
        riderId = activeRiders[nextDeliveredCursor % activeRiders.length].id;
        nextDeliveredCursor += 1;
      }

      const timeline = buildTimestampsAndHistory({
        status,
        bucketIndex,
        marker,
        adminId,
        nowMs,
      });

      const orderInsert = await client.query(
        `INSERT INTO orders (
           store_id,
           rider_id,
           customer_name,
           customer_latitude,
           customer_longitude,
           amount,
           status,
           cancel_reason,
           created_at,
           accepted_at,
           assigned_at,
           picked_up_at,
           delivered_at,
           cancelled_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id`,
        [
          store.id,
          riderId,
          customerName,
          customerLatitude,
          customerLongitude,
          amount,
          status,
          timeline.cancelReason,
          timeline.createdAt,
          timeline.acceptedAt,
          timeline.assignedAt,
          timeline.pickedUpAt,
          timeline.deliveredAt,
          timeline.cancelledAt,
        ]
      );

      const orderId = orderInsert.rows[0].id;

      for (const entry of timeline.history) {
        await client.query(
          `INSERT INTO order_status_history (
             order_id, from_status, to_status, changed_by, note, changed_at
           )
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            orderId,
            entry.fromStatus,
            entry.toStatus,
            entry.changedBy,
            entry.note,
            entry.changedAt,
          ]
        );
      }

      createdCount += 1;
      createdByStatus[status] = (createdByStatus[status] || 0) + 1;
    }

    await client.query("COMMIT");

    console.log(
      `Summary on ${connectedDb}: orders created=${createdCount}, existing_skipped=${skippedCount}, total_target=${statusPlan.length}`
    );
    if (createdCount > 0) {
      console.log(`Created by status: ${JSON.stringify(createdByStatus)}`);
    }
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    console.error(
      "Demo order seeding failed:",
      error.message || error.code || "Unknown error"
    );
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  seedOrders().catch((error) => {
    console.error(
      "Demo order seeding failed:",
      error.message || error.code || "Unknown error"
    );
    process.exitCode = 1;
  });
}
