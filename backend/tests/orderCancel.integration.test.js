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

const TEST_SECRET = "cancel-integration-test-jwt-secret-32-chars";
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
let adminUserId;
let adminToken;
let riderToken;
let storeId;
let riderId;

async function createTestOrder({
  status = "placed",
  assignedRiderId = null,
  cancelReason = null,
} = {}) {
  const res = await pool.query(
    `INSERT INTO orders (
       store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status, cancel_reason
     )
     VALUES ($1, $2, $3, 21.148, 79.085, 250.00, $4, $5)
     RETURNING id`,
    [storeId, assignedRiderId, `Cancel Test ${runId}`, status, cancelReason]
  );

  const orderId = res.rows[0].id;
  createdOrderIds.push(orderId);

  await pool.query(
    `INSERT INTO order_status_history (order_id, from_status, to_status, note)
     VALUES ($1, NULL, 'placed', 'Order placed')`,
    [orderId]
  );

  if (status !== "placed") {
    await pool.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, note)
       VALUES ($1, 'placed', $2, 'Test setup transition')`,
      [orderId, status]
    );
  }

  return orderId;
}

describe("Manual Order Cancellation API (PostgreSQL)", () => {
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

    const hash = await bcrypt.hash("CancelTestPass!123", 10);

    const adminRes = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'admin', TRUE)
       RETURNING id`,
      ["Cancel Test Admin", `cancel-admin-${runId}@example.test`, hash]
    );
    adminUserId = adminRes.rows[0].id;
    createdUserIds.push(adminUserId);

    const riderUserRes = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'rider', TRUE)
       RETURNING id`,
      ["Cancel Test Rider", `cancel-rider-${runId}@example.test`, hash]
    );
    const riderUserId = riderUserRes.rows[0].id;
    createdUserIds.push(riderUserId);

    const riderRes = await pool.query(
      `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
       VALUES ($1, 21.145, 79.082, TRUE)
       RETURNING id`,
      [riderUserId]
    );
    riderId = riderRes.rows[0].id;
    createdRiderIds.push(riderId);

    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, 21.145, 79.082)
       RETURNING id`,
      [`Cancel Test Store ${runId}`, "Dharampeth, Nagpur"]
    );
    storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);

    adminToken = jwt.sign(
      { sub: String(adminUserId), role: "admin" },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    riderToken = jwt.sign(
      { sub: String(riderUserId), role: "rider", riderId },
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

  it("rejects unauthenticated requests (401) and rider requests (403)", async () => {
    const orderId = await createTestOrder({ status: "placed" });

    const unauth = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cancelReason: "Customer requested cancellation" }),
    });
    assert.equal(unauth.status, 401);

    const riderForbidden = await fetch(
      `${baseUrl}/api/orders/${orderId}/cancel`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderToken}`,
        },
        body: JSON.stringify({
          cancelReason: "Customer requested cancellation",
        }),
      }
    );
    assert.equal(riderForbidden.status, 403);
  });

  it("returns 400 for invalid order IDs, non-object bodies, and invalid cancelReason values", async () => {
    for (const badId of ["0", "-1", "abc", "1.5", "99999999999"]) {
      const res = await fetch(`${baseUrl}/api/orders/${badId}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          cancelReason: "Customer requested cancellation",
        }),
      });
      assert.equal(res.status, 400);
    }

    const orderId = await createTestOrder({ status: "placed" });

    const missingBodyRes = await fetch(
      `${baseUrl}/api/orders/${orderId}/cancel`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(missingBodyRes.status, 400);

    const invalidBodies = [
      [],
      "Customer cancelled",
      {},
      { cancelReason: null },
      { cancelReason: 123 },
      { cancelReason: "" },
      { cancelReason: "   " },
      { cancelReason: "x".repeat(101) },
    ];

    for (const payload of invalidBodies) {
      const res = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
    }
  });

  it("returns 404 when cancelling a nonexistent order", async () => {
    const res = await fetch(`${baseUrl}/api/orders/999999999/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancelReason: "Order not found test" }),
    });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.success, false);
  });

  it("cancels a placed order, persists trimmed reason and timestamp, keeps riderId null, and ignores client overrides", async () => {
    const orderId = await createTestOrder({ status: "placed" });
    const fakeTimestamp = "2001-01-01T00:00:00.000Z";

    const res = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        cancelReason: "  Customer requested cancellation  ",
        status: "delivered",
        riderId,
        cancelledAt: fakeTimestamp,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.order.id, orderId);
    assert.equal(body.order.status, "cancelled");
    assert.equal(
      body.order.cancelReason,
      "Customer requested cancellation"
    );
    assert.equal(body.order.riderId, null);
    assert.equal(body.order.rider, null);
    assert.ok(body.order.cancelledAt);
    assert.notEqual(body.order.cancelledAt, fakeTimestamp);

    const lastHistory =
      body.order.statusHistory[body.order.statusHistory.length - 1];
    assert.equal(lastHistory.fromStatus, "placed");
    assert.equal(lastHistory.toStatus, "cancelled");
    assert.equal(lastHistory.changedBy, adminUserId);
    assert.equal(lastHistory.note, "Customer requested cancellation");

    const dbRow = await pool.query(
      `SELECT status, cancel_reason, cancelled_at, rider_id
       FROM orders
       WHERE id = $1`,
      [orderId]
    );
    assert.equal(dbRow.rows[0].status, "cancelled");
    assert.equal(
      dbRow.rows[0].cancel_reason,
      "Customer requested cancellation"
    );
    assert.ok(dbRow.rows[0].cancelled_at);
    assert.equal(dbRow.rows[0].rider_id, null);
  });

  it("cancels an accepted order and records accepted -> cancelled history", async () => {
    const orderId = await createTestOrder({ status: "accepted" });

    const res = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancelReason: "Out of stock at store" }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.order.status, "cancelled");
    assert.equal(body.order.cancelReason, "Out of stock at store");
    assert.equal(body.order.riderId, null);
    assert.ok(body.order.cancelledAt);

    const lastHistory =
      body.order.statusHistory[body.order.statusHistory.length - 1];
    assert.equal(lastHistory.fromStatus, "accepted");
    assert.equal(lastHistory.toStatus, "cancelled");
    assert.equal(lastHistory.changedBy, adminUserId);
    assert.equal(lastHistory.note, "Out of stock at store");
  });

  it("returns 409 for rider_assigned, picked_up, delivered, and already-cancelled orders", async () => {
    const blockedOrders = [
      await createTestOrder({
        status: "rider_assigned",
        assignedRiderId: riderId,
      }),
      await createTestOrder({ status: "picked_up", assignedRiderId: riderId }),
      await createTestOrder({ status: "delivered", assignedRiderId: riderId }),
      await createTestOrder({
        status: "cancelled",
        cancelReason: "Original reason",
      }),
    ];

    for (const blockedOrderId of blockedOrders) {
      const res = await fetch(
        `${baseUrl}/api/orders/${blockedOrderId}/cancel`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ cancelReason: "Should fail" }),
        }
      );
      assert.equal(res.status, 409);
      const body = await res.json();
      assert.equal(body.success, false);
    }

    const cancelledCheck = await pool.query(
      `SELECT cancel_reason FROM orders WHERE id = $1`,
      [blockedOrders[3]]
    );
    assert.equal(cancelledCheck.rows[0].cancel_reason, "Original reason");
  });

  it("allows only one concurrent cancel request on the same order to succeed", async () => {
    const orderId = await createTestOrder({ status: "placed" });

    const responses = await Promise.all([
      fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ cancelReason: "First cancel request" }),
      }),
      fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ cancelReason: "Second cancel request" }),
      }),
    ]);

    const statuses = responses.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409]);

    const historyRes = await pool.query(
      `SELECT from_status, to_status
       FROM order_status_history
       WHERE order_id = $1
       ORDER BY changed_at ASC, id ASC`,
      [orderId]
    );
    const transitions = historyRes.rows.map(
      (h) => `${h.from_status}->${h.to_status}`
    );
    assert.deepEqual(transitions, ["null->placed", "placed->cancelled"]);
  });

  it("handles concurrent accept and cancel on a placed order with exactly one winner and consistent history", async () => {
    // Ensure test rider has capacity (< 2 active orders) so accept can win if scheduled first
    await pool.query(
      `UPDATE orders
       SET status = 'delivered', delivered_at = NOW()
       WHERE rider_id = $1 AND status IN ('rider_assigned', 'picked_up')`,
      [riderId]
    );

    const orderId = await createTestOrder({ status: "placed" });

    const [acceptRes, cancelRes] = await Promise.all([
      fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ cancelReason: "Concurrent cancel" }),
      }),
    ]);

    const statuses = [acceptRes.status, cancelRes.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const orderRow = await pool.query(
      `SELECT status, rider_id, cancel_reason, cancelled_at
       FROM orders
       WHERE id = $1`,
      [orderId]
    );
    const historyRes = await pool.query(
      `SELECT from_status, to_status
       FROM order_status_history
       WHERE order_id = $1
       ORDER BY changed_at ASC, id ASC`,
      [orderId]
    );
    const transitions = historyRes.rows.map(
      (h) => `${h.from_status}->${h.to_status}`
    );

    if (cancelRes.status === 200) {
      assert.equal(orderRow.rows[0].status, "cancelled");
      assert.equal(orderRow.rows[0].rider_id, null);
      assert.equal(orderRow.rows[0].cancel_reason, "Concurrent cancel");
      assert.ok(orderRow.rows[0].cancelled_at);
      assert.deepEqual(transitions, ["null->placed", "placed->cancelled"]);
    } else {
      assert.ok(
        ["accepted", "rider_assigned"].includes(orderRow.rows[0].status)
      );
      assert.equal(orderRow.rows[0].cancel_reason, null);
      assert.equal(orderRow.rows[0].cancelled_at, null);
      if (orderRow.rows[0].status === "rider_assigned") {
        assert.ok(orderRow.rows[0].rider_id);
        assert.deepEqual(transitions, [
          "null->placed",
          "placed->accepted",
          "accepted->rider_assigned",
        ]);
      } else {
        assert.equal(orderRow.rows[0].rider_id, null);
        assert.deepEqual(transitions, ["null->placed", "placed->accepted"]);
      }
    }
  });
});
