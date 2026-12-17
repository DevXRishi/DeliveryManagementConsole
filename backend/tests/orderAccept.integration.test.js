import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { haversineDistanceMeters } from "../src/utils/geo.js";

const DEV_DB_NAME = "delivery_management_db";
const testDbName = process.env.TEST_DB_NAME?.trim() || "";

if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to run integration tests in production mode.");
}

if (!testDbName) {
  throw new Error(
    "TEST_DB_NAME is required to run integration tests. Set e.g. $env:TEST_DB_NAME='delivery_management_test' after initializing it with npm run db:init."
  );
}

if (testDbName === DEV_DB_NAME) {
  throw new Error(
    `Refusing to run integration tests against development database "${DEV_DB_NAME}". Use a dedicated TEST_DB_NAME.`
  );
}

process.env.DATABASE_URL = "";
process.env.DB_NAME = testDbName;

const TEST_SECRET = "accept-integration-test-jwt-secret-32-chars";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const STORE_LAT = -75.0;
const STORE_LNG = -140.0;

const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let server;
let baseUrl;
let adminToken;
let riderToken;
let storeId;

let nearRider;
let farRider;
let offlineCloserRider;
let inactiveCloserRider;
let farAssignedOrderId;
let farPickedUpOrderId;

async function createUser(name, email, role, isActive = true) {
  const hash = await bcrypt.hash("AcceptTestPass!123", 10);
  const res = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [name, email, hash, role, isActive]
  );
  createdUserIds.push(res.rows[0].id);
  return res.rows[0].id;
}

async function createRider(userId, lat, lng, isOnline = true) {
  const res = await pool.query(
    `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [userId, lat, lng, isOnline]
  );
  createdRiderIds.push(res.rows[0].id);
  return { id: res.rows[0].id, userId, lat, lng };
}

async function createTestOrder({
  status = "placed",
  riderId = null,
  customerName = "Test Customer",
} = {}) {
  const res = await pool.query(
    `INSERT INTO orders (
       store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
     )
     VALUES ($1, $2, $3, -75.02, -140.02, 200.00, $4)
     RETURNING id`,
    [storeId, riderId, customerName, status]
  );
  const orderId = res.rows[0].id;
  createdOrderIds.push(orderId);

  await pool.query(
    `INSERT INTO order_status_history (order_id, from_status, to_status, note)
     VALUES ($1, NULL, $2, 'Test setup')`,
    [orderId, status]
  );

  return orderId;
}

describe("Order Acceptance & Nearest-Rider Assignment (PostgreSQL)", () => {
  before(async () => {
    const dbCheck = await pool.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;

    if (connectedDb === DEV_DB_NAME || connectedDb !== testDbName) {
      throw new Error(
        `Refusing to run integration tests against unexpected database "${connectedDb}". Expected "${testDbName}".`
      );
    }

    const adminUserId = await createUser(
      "Accept Test Admin",
      `accept-admin-${runId}@example.test`,
      "admin",
      true
    );
    const nearUserId = await createUser(
      "Near Rider",
      `accept-near-${runId}@example.test`,
      "rider",
      true
    );
    const farUserId = await createUser(
      "Far Rider",
      `accept-far-${runId}@example.test`,
      "rider",
      true
    );
    const offlineUserId = await createUser(
      "Offline Rider",
      `accept-offline-${runId}@example.test`,
      "rider",
      true
    );
    const inactiveUserId = await createUser(
      "Inactive Rider",
      `accept-inactive-${runId}@example.test`,
      "rider",
      false
    );

    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [`Accept Test Store ${runId}`, "100 South Ice", STORE_LAT, STORE_LNG]
    );
    storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);

    // Offline and inactive riders sit directly at the store (0m) to verify exclusion
    offlineCloserRider = await createRider(
      offlineUserId,
      STORE_LAT,
      STORE_LNG,
      false
    );
    inactiveCloserRider = await createRider(
      inactiveUserId,
      STORE_LAT,
      STORE_LNG,
      true
    );
    nearRider = await createRider(nearUserId, -75.01, -140.01, true);
    farRider = await createRider(farUserId, -75.1, -140.1, true);

    adminToken = jwt.sign(
      { sub: String(adminUserId), role: "admin" },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    riderToken = jwt.sign(
      { sub: String(nearUserId), role: "rider", riderId: nearRider.id },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (createdOrderIds.length > 0) {
      await pool.query("DELETE FROM orders WHERE id = ANY($1::int[])", [
        createdOrderIds,
      ]);
    }
    if (createdStoreIds.length > 0) {
      await pool.query("DELETE FROM stores WHERE id = ANY($1::int[])", [
        createdStoreIds,
      ]);
    }
    if (createdRiderIds.length > 0) {
      await pool.query("DELETE FROM riders WHERE id = ANY($1::int[])", [
        createdRiderIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [
        createdUserIds,
      ]);
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();

    if (prevSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = prevSecret;
    }
  });

  it("computes Haversine distance accurately", () => {
    assert.equal(haversineDistanceMeters(12.9716, 77.5946, 12.9716, 77.5946), 0);
    const dNear = haversineDistanceMeters(
      STORE_LAT,
      STORE_LNG,
      nearRider.lat,
      nearRider.lng
    );
    const dFar = haversineDistanceMeters(
      STORE_LAT,
      STORE_LNG,
      farRider.lat,
      farRider.lng
    );
    assert.ok(dNear > 0 && dNear < dFar);
  });

  it("rejects unauthenticated requests (401) and rider role (403)", async () => {
    const orderId = await createTestOrder();

    const unauth = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
    });
    assert.equal(unauth.status, 401);

    const asRider = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(asRider.status, 403);
  });

  it("returns 400 for invalid order IDs and 404 for nonexistent orders", async () => {
    for (const badId of ["0", "-1", "1.5", "abc", "9999999999999"]) {
      const res = await fetch(`${baseUrl}/api/orders/${badId}/accept`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 400);
    }

    const missing = await fetch(`${baseUrl}/api/orders/99999999/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), {
      success: false,
      message: "Order not found",
    });
  });

  it("accepts a placed order, skips offline/inactive riders, and assigns nearest eligible rider", async () => {
    const orderId = await createTestOrder();

    const res = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.success, true);
    assert.equal(body.queuedForRider, false);
    assert.equal(body.order.id, orderId);
    assert.equal(body.order.status, "rider_assigned");
    assert.equal(body.order.riderId, nearRider.id);
    assert.notEqual(body.order.riderId, offlineCloserRider.id);
    assert.notEqual(body.order.riderId, inactiveCloserRider.id);
    assert.ok(body.order.acceptedAt);
    assert.ok(body.order.assignedAt);

    const transitions = body.order.statusHistory.map(
      (h) => `${h.fromStatus}->${h.toStatus}`
    );
    assert.deepEqual(transitions, [
      "null->placed",
      "placed->accepted",
      "accepted->rider_assigned",
    ]);
  });

  it("breaks equal-distance ties using the smallest rider ID", async () => {
    // Move farRider to exact same coordinates as nearRider temporarily
    await pool.query(
      `UPDATE riders SET current_latitude = $1, current_longitude = $2 WHERE id = $3`,
      [nearRider.lat, nearRider.lng, farRider.id]
    );

    try {
      const orderId = await createTestOrder();
      const res = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.order.riderId, Math.min(nearRider.id, farRider.id));
    } finally {
      await pool.query(
        `UPDATE riders SET current_latitude = $1, current_longitude = $2 WHERE id = $3`,
        [farRider.lat, farRider.lng, farRider.id]
      );
    }
  });

  it("excludes riders with 2 active orders and does not count delivered orders as active", async () => {
    // nearRider already has 2 active orders from previous two tests (or ensure 2 active)
    const activeCheck = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM orders WHERE rider_id = $1 AND status IN ('rider_assigned', 'picked_up')`,
      [nearRider.id]
    );
    assert.equal(activeCheck.rows[0].cnt, 2);

    // Give farRider 2 delivered orders (0 active)
    await createTestOrder({ status: "delivered", riderId: farRider.id });
    await createTestOrder({ status: "delivered", riderId: farRider.id });

    const orderId = await createTestOrder();
    const res = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.queuedForRider, false);
    assert.equal(body.order.status, "rider_assigned");
    assert.equal(body.order.riderId, farRider.id);
    farAssignedOrderId = body.order.id;
  });

  it("keeps order in accepted status (queuedForRider: true) when no eligible rider is available", async () => {
    // Fill farRider's remaining active slot so both nearRider (2) and farRider (2) are full
    farPickedUpOrderId = await createTestOrder({
      status: "picked_up",
      riderId: farRider.id,
    });

    const orderId = await createTestOrder();
    const res = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.queuedForRider, true);
    assert.equal(body.order.status, "accepted");
    assert.equal(body.order.riderId, null);
    assert.equal(body.order.rider, null);
    assert.ok(body.order.acceptedAt);
    assert.equal(body.order.assignedAt, null);
    assert.deepEqual(
      body.order.statusHistory.map((h) => `${h.fromStatus}->${h.toStatus}`),
      ["null->placed", "placed->accepted"]
    );

    // Re-accepting a queued 'accepted' order must return 409
    const reaccept = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reaccept.status, 409);
  });

  it("returns 409 when accepting non-placed orders", async () => {
    const existingNonPlacedIds = [farAssignedOrderId, farPickedUpOrderId];
    const createdNonPlaced = [
      await createTestOrder({ status: "accepted", riderId: null }),
      await createTestOrder({ status: "delivered", riderId: farRider.id }),
      await createTestOrder({ status: "cancelled", riderId: null }),
    ];

    for (const orderId of [...existingNonPlacedIds, ...createdNonPlaced]) {
      const res = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 409);
      const body = await res.json();
      assert.equal(body.success, false);
    }
  });

  it("allows only one concurrent accept request to succeed for the same order", async () => {
    const orderId = await createTestOrder();

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      )
    );

    const statuses = responses.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409, 409, 409, 409]);
  });

  it("prevents exceeding the 2-order limit under concurrent assignments with zero 500 errors", async () => {
    // Reset test riders' active orders cleanly so nearRider has 1 active and farRider has 0 active (3 open slots)
    await pool.query(
      `UPDATE orders
       SET status = 'delivered', delivered_at = NOW()
       WHERE rider_id = ANY($1::int[])
         AND status IN ('rider_assigned', 'picked_up')`,
      [[nearRider.id, farRider.id]]
    );
    await createTestOrder({ status: "picked_up", riderId: nearRider.id });

    const placedIds = await Promise.all([
      createTestOrder(),
      createTestOrder(),
      createTestOrder(),
      createTestOrder(),
    ]);

    const responses = await Promise.all(
      placedIds.map((id) =>
        fetch(`${baseUrl}/api/orders/${id}/accept`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      )
    );

    for (const res of responses) {
      assert.equal(res.status, 200);
    }

    const bodies = await Promise.all(responses.map((r) => r.json()));
    const assigned = bodies.filter(
      (b) => b.order.status === "rider_assigned"
    );
    const queued = bodies.filter((b) => b.order.status === "accepted");

    assert.equal(assigned.length, 3);
    assert.equal(queued.length, 1);
    assert.equal(queued[0].queuedForRider, true);
    assert.equal(queued[0].order.riderId, null);

    const queuedRow = await pool.query(
      `SELECT status, rider_id, accepted_at, assigned_at
       FROM orders
       WHERE id = $1`,
      [queued[0].order.id]
    );
    assert.equal(queuedRow.rows.length, 1);
    assert.equal(queuedRow.rows[0].status, "accepted");
    assert.equal(queuedRow.rows[0].rider_id, null);
    assert.ok(queuedRow.rows[0].accepted_at);
    assert.equal(queuedRow.rows[0].assigned_at, null);

    const countsRes = await pool.query(
      `SELECT rider_id, COUNT(*)::int AS active_count
       FROM orders
       WHERE rider_id = ANY($1::int[])
         AND status IN ('rider_assigned', 'picked_up')
       GROUP BY rider_id`,
      [[nearRider.id, farRider.id]]
    );

    for (const row of countsRes.rows) {
      assert.ok(row.active_count <= 2);
    }
    const totalActive = countsRes.rows.reduce(
      (sum, r) => sum + r.active_count,
      0
    );
    assert.equal(totalActive, 4);
  });
});
