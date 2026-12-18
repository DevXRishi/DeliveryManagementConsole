import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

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

const TEST_SECRET = "reports-integration-jwt-secret-32-chars";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let server;
let baseUrl;
let adminToken;
let riderToken;
let storeId;
let riderAId;
let riderBId;

async function createUser(name, prefix, role) {
  const hash = await bcrypt.hash("ReportTestPass!123", 10);
  const res = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     RETURNING id`,
    [name, `${prefix}-${runId}@test.local`, hash, role]
  );
  createdUserIds.push(res.rows[0].id);
  return res.rows[0].id;
}

async function createRider(userId, isOnline = true) {
  const res = await pool.query(
    `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
     VALUES ($1, 21.1458, 79.0882, $2)
     RETURNING id`,
    [userId, isOnline]
  );
  createdRiderIds.push(res.rows[0].id);
  return res.rows[0].id;
}

async function insertDatedOrder({
  status,
  riderId = null,
  createdAt,
  deliveredAt = null,
  cancelledAt = null,
}) {
  const res = await pool.query(
    `INSERT INTO orders (
       store_id, rider_id, customer_name, customer_latitude, customer_longitude,
       amount, status, created_at, delivered_at, cancelled_at
     )
     VALUES ($1, $2, 'Report Customer', 21.15, 79.09, 250.00, $3, $4, $5, $6)
     RETURNING id`,
    [storeId, riderId, status, createdAt, deliveredAt, cancelledAt]
  );
  createdOrderIds.push(res.rows[0].id);
  return res.rows[0].id;
}

describe("Reports API integration (PostgreSQL)", () => {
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

    const adminUserId = await createUser("Reports Admin", "rep-admin", "admin");
    const riderAUserId = await createUser("Reports Rider A", "rep-ra", "rider");
    const riderBUserId = await createUser("Reports Rider B", "rep-rb", "rider");

    riderAId = await createRider(riderAUserId, true);
    riderBId = await createRider(riderBUserId, false);

    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, 'Nagpur Report Hub', 21.1458, 79.0882)
       RETURNING id`,
      [`Reports Test Store ${runId}`]
    );
    storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);

    adminToken = jwt.sign({ sub: String(adminUserId), role: "admin" }, TEST_SECRET, {
      expiresIn: "1h",
    });
    riderToken = jwt.sign(
      { sub: String(riderAUserId), role: "rider", riderId: riderAId },
      TEST_SECRET,
      { expiresIn: "1h" }
    );

    // Day 1 inside window: 2025-01-10
    await insertDatedOrder({
      status: "delivered",
      riderId: riderAId,
      createdAt: "2025-01-10T08:00:00.000Z",
      deliveredAt: "2025-01-10T08:06:00.000Z", // 6.00 min
    });
    await insertDatedOrder({
      status: "delivered",
      riderId: riderAId,
      createdAt: "2025-01-10T10:00:00.000Z",
      deliveredAt: "2025-01-10T10:12:00.000Z", // 12.00 min
    });
    await insertDatedOrder({
      status: "cancelled",
      riderId: null,
      createdAt: "2025-01-10T12:00:00.000Z",
      cancelledAt: "2025-01-10T12:02:00.000Z",
    });
    await insertDatedOrder({
      status: "placed",
      riderId: null,
      createdAt: "2025-01-10T14:00:00.000Z",
    });

    // Day 2 inside window: 2025-01-11
    await insertDatedOrder({
      status: "accepted",
      riderId: null,
      createdAt: "2025-01-11T09:00:00.000Z",
    });
    await insertDatedOrder({
      status: "rider_assigned",
      riderId: riderBId,
      createdAt: "2025-01-11T11:00:00.000Z",
    });
    await insertDatedOrder({
      status: "picked_up",
      riderId: riderAId,
      createdAt: "2025-01-11T23:50:00.000Z",
    });

    // Outside window boundaries (before 2025-01-10 and after 2025-01-11)
    await insertDatedOrder({
      status: "cancelled",
      riderId: null,
      createdAt: "2025-01-09T23:59:59.000Z",
      cancelledAt: "2025-01-10T00:01:00.000Z",
    });
    await insertDatedOrder({
      status: "delivered",
      riderId: riderBId,
      createdAt: "2025-01-12T00:00:00.000Z",
      deliveredAt: "2025-01-12T00:20:00.000Z",
    });

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    if (createdRiderIds.length > 0) {
      await pool.query(
        `UPDATE orders
         SET status = 'delivered', delivered_at = COALESCE(delivered_at, NOW())
         WHERE rider_id = ANY($1::int[])
           AND status IN ('rider_assigned', 'picked_up')`,
        [createdRiderIds]
      );
    }

    if (createdOrderIds.length > 0) {
      await pool.query(`DELETE FROM orders WHERE id = ANY($1::int[])`, [
        createdOrderIds,
      ]);
    }
    if (createdStoreIds.length > 0) {
      await pool.query(`DELETE FROM stores WHERE id = ANY($1::int[])`, [
        createdStoreIds,
      ]);
    }
    if (createdRiderIds.length > 0) {
      await pool.query(`DELETE FROM riders WHERE id = ANY($1::int[])`, [
        createdRiderIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [
        createdUserIds,
      ]);
    }

    if (prevSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = prevSecret;
    }

    await pool.end();
  });

  it("enforces authentication (401) and admin-only access (403)", async () => {
    const unauth = await fetch(`${baseUrl}/api/reports/summary`);
    assert.equal(unauth.status, 401);

    const asRider = await fetch(`${baseUrl}/api/reports/summary`, {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(asRider.status, 403);
  });

  it("rejects invalid date inputs and reversed date ranges with 400", async () => {
    const badQueries = [
      "from=",
      "to=%20%20",
      "from=not-a-date",
      "from=2025-02-30",
      "to=2025-13-01",
      "from=2025-01-12&to=2025-01-10",
      "from=2025-01-10&from=2025-01-11",
    ];

    for (const qs of badQueries) {
      const res = await fetch(`${baseUrl}/api/reports/summary?${qs}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 400, `Expected 400 for query: ${qs}`);
      const body = await res.json();
      assert.equal(body.success, false);
    }
  });

  it("handles an empty period safely without division-by-zero errors", async () => {
    const res = await fetch(
      `${baseUrl}/api/reports/summary?from=1999-01-01&to=1999-01-05`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.success, true);
    assert.deepEqual(body.summary.filters, {
      from: "1999-01-01",
      to: "1999-01-05",
    });
    assert.deepEqual(body.summary.totals, {
      totalOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
    });
    assert.deepEqual(body.summary.averageDeliveryTime, {
      averageMinutes: null,
      unit: "minutes",
      sampleSize: 0,
    });
    assert.deepEqual(body.summary.cancellationRate, {
      ratePercent: 0,
      cancelledCount: 0,
      totalOrders: 0,
    });
    assert.deepEqual(body.summary.statusBreakdown, {
      placed: 0,
      accepted: 0,
      rider_assigned: 0,
      picked_up: 0,
      delivered: 0,
      cancelled: 0,
    });
    assert.deepEqual(body.summary.dailyOrderTrend, []);
  });

  it("computes accurate metrics, rider breakdown, status breakdown, and daily trend within date range", async () => {
    const res = await fetch(
      `${baseUrl}/api/reports/summary?from=2025-01-10&to=2025-01-11`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    const { summary } = body;

    assert.deepEqual(summary.totals, {
      totalOrders: 7,
      deliveredOrders: 2,
      cancelledOrders: 1,
    });

    // Average of 6.00 min and 12.00 min = 9.00 min
    assert.equal(summary.averageDeliveryTime.averageMinutes, 9);
    assert.equal(summary.averageDeliveryTime.unit, "minutes");
    assert.equal(summary.averageDeliveryTime.sampleSize, 2);

    // 1 / 7 * 100 = 14.29%
    assert.deepEqual(summary.cancellationRate, {
      ratePercent: 14.29,
      cancelledCount: 1,
      totalOrders: 7,
    });

    assert.deepEqual(summary.statusBreakdown, {
      placed: 1,
      accepted: 1,
      rider_assigned: 1,
      picked_up: 1,
      delivered: 2,
      cancelled: 1,
    });

    const riderAStats = summary.ordersPerRider.find(
      (r) => r.riderId === riderAId
    );
    const riderBStats = summary.ordersPerRider.find(
      (r) => r.riderId === riderBId
    );

    assert.deepEqual(
      {
        deliveredOrders: riderAStats.deliveredOrders,
        activeOrders: riderAStats.activeOrders,
        totalAssignedOrders: riderAStats.totalAssignedOrders,
      },
      {
        deliveredOrders: 2,
        activeOrders: 1,
        totalAssignedOrders: 3,
      }
    );

    assert.deepEqual(
      {
        deliveredOrders: riderBStats.deliveredOrders,
        activeOrders: riderBStats.activeOrders,
        totalAssignedOrders: riderBStats.totalAssignedOrders,
      },
      {
        deliveredOrders: 0,
        activeOrders: 1,
        totalAssignedOrders: 1,
      }
    );

    assert.deepEqual(summary.dailyOrderTrend, [
      {
        date: "2025-01-10",
        totalOrders: 4,
        deliveredOrders: 2,
        cancelledOrders: 1,
      },
      {
        date: "2025-01-11",
        totalOrders: 3,
        deliveredOrders: 0,
        cancelledOrders: 0,
      },
    ]);
  });

  it("supports unfiltered summary requests and includes single-bound filters", async () => {
    const res = await fetch(
      `${baseUrl}/api/reports/summary?from=2025-01-11`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.summary.filters.from, "2025-01-11");
    assert.equal(body.summary.filters.to, null);
    assert.ok(body.summary.totals.totalOrders >= 4);

    const unfiltered = await fetch(`${baseUrl}/api/reports/summary`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(unfiltered.status, 200);
    const fullBody = await unfiltered.json();
    assert.ok(fullBody.summary.totals.totalOrders >= 9);
  });
});
