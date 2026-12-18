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

const TEST_SECRET = "lifecycle-integration-jwt-secret-32-chars";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");
const { advanceActiveRidersMovement } = await import(
  "../src/services/orderService.js"
);

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const STORE_LAT = -68.0;
const STORE_LNG = 140.0;
const CUSTOMER_LAT = -68.0018;
const CUSTOMER_LNG = 140.0;

const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let server;
let baseUrl;
let adminToken;
let rider1Token;
let rider2Token;
let storeId;
let rider1;
let rider2;

async function createUser(name, prefix, role, isActive = true) {
  const hash = await bcrypt.hash("LifecyclePass!123", 10);
  const res = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [name, `${prefix}-${runId}@test.local`, hash, role, isActive]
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

describe("End-to-End Order Lifecycle & DB Invariants (PostgreSQL)", () => {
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

    const adminUserId = await createUser("Lifecycle Admin", "lc-admin", "admin");
    const r1UserId = await createUser("Lifecycle Rider 1", "lc-r1", "rider");
    const r2UserId = await createUser("Lifecycle Rider 2", "lc-r2", "rider");

    // Place rider1 ~180m from store and rider2 ~1200m from store
    rider1 = await createRider(r1UserId, -67.9984, 140.0, true);
    rider2 = await createRider(r2UserId, -68.011, 140.0, true);

    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [`Lifecycle Store ${runId}`, "Antarctic Test Hub", STORE_LAT, STORE_LNG]
    );
    storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);

    adminToken = jwt.sign({ sub: String(adminUserId), role: "admin" }, TEST_SECRET, {
      expiresIn: "1h",
    });
    rider1Token = jwt.sign(
      { sub: String(r1UserId), role: "rider", riderId: rider1.id },
      TEST_SECRET,
      { expiresIn: "1h" }
    );
    rider2Token = jwt.sign(
      { sub: String(r2UserId), role: "rider", riderId: rider2.id },
      TEST_SECRET,
      { expiresIn: "1h" }
    );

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

  it("executes full sequential lifecycle from HTTP create/accept through worker pickup/delivery without skipped transitions", async () => {
    // 1. Admin creates placed order
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        storeId,
        customerName: "Lifecycle Customer",
        customerLatitude: CUSTOMER_LAT,
        customerLongitude: CUSTOMER_LNG,
        amount: 325.5,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    const orderId = createdBody.order.id;
    createdOrderIds.push(orderId);
    assert.equal(createdBody.order.status, "placed");

    // 2. Admin accepts -> assigns nearest eligible rider1
    const acceptRes = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(acceptRes.status, 200);
    const acceptBody = await acceptRes.json();
    assert.equal(acceptBody.queuedForRider, false);
    assert.equal(acceptBody.order.status, "rider_assigned");
    assert.equal(acceptBody.order.riderId, rider1.id);

    // Manual cancel & re-accept must now be rejected with 409
    const lateCancel = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancelReason: "Too late" }),
    });
    assert.equal(lateCancel.status, 409);

    const reaccept = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reaccept.status, 409);

    // 3. Move to store in two ticks -> transitions rider_assigned -> picked_up
    await advanceActiveRidersMovement({ stepMeters: 120 });
    await advanceActiveRidersMovement({ stepMeters: 120 });

    const afterPickup = await fetch(`${baseUrl}/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${rider1Token}` },
    });
    assert.equal(afterPickup.status, 200);
    const pickupOrder = (await afterPickup.json()).order;
    assert.equal(pickupOrder.status, "picked_up");
    assert.ok(pickupOrder.pickedUpAt);
    assert.equal(pickupOrder.deliveredAt, null);

    // Cancel remains rejected (409) in picked_up state
    const cancelAtPickup = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancelReason: "Too late at pickup" }),
    });
    assert.equal(cancelAtPickup.status, 409);

    // Unrelated rider2 cannot inspect rider1's order (403)
    const crossRider = await fetch(`${baseUrl}/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${rider2Token}` },
    });
    assert.equal(crossRider.status, 403);

    // 4. Move to customer -> transitions picked_up -> delivered
    await advanceActiveRidersMovement({ stepMeters: 120 });
    await advanceActiveRidersMovement({ stepMeters: 150 });

    const afterDelivery = await fetch(`${baseUrl}/api/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(afterDelivery.status, 200);
    const deliveredOrder = (await afterDelivery.json()).order;

    assert.equal(deliveredOrder.status, "delivered");
    assert.ok(deliveredOrder.createdAt);
    assert.ok(deliveredOrder.acceptedAt);
    assert.ok(deliveredOrder.assignedAt);
    assert.ok(deliveredOrder.pickedUpAt);
    assert.ok(deliveredOrder.deliveredAt);
    assert.equal(deliveredOrder.cancelledAt, null);

    assert.deepEqual(
      deliveredOrder.statusHistory.map((h) => `${h.fromStatus}->${h.toStatus}`),
      [
        "null->placed",
        "placed->accepted",
        "accepted->rider_assigned",
        "rider_assigned->picked_up",
        "picked_up->delivered",
      ]
    );

    // Terminal state rejects subsequent accept/cancel cleanly
    const terminalCancel = await fetch(`${baseUrl}/api/orders/${orderId}/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ cancelReason: "Terminal cancel" }),
    });
    assert.equal(terminalCancel.status, 409);
  });

  it("never skips pickup even if an assigned rider already sits at the customer coordinates", async () => {
    // Move rider1 exactly onto customer destination while order is still rider_assigned
    await pool.query(
      `UPDATE riders SET current_latitude = $1, current_longitude = $2 WHERE id = $3`,
      [CUSTOMER_LAT, CUSTOMER_LNG, rider1.id]
    );

    const res = await pool.query(
      `INSERT INTO orders (
         store_id, rider_id, customer_name, customer_latitude, customer_longitude,
         amount, status, accepted_at, assigned_at
       )
       VALUES ($1, $2, 'Anti-Skip Customer', $3, $4, 150, 'rider_assigned', NOW(), NOW())
       RETURNING id`,
      [storeId, rider1.id, CUSTOMER_LAT, CUSTOMER_LNG]
    );
    const orderId = res.rows[0].id;
    createdOrderIds.push(orderId);

    // One large tick moves rider1 from customer -> store and marks picked_up, NOT delivered
    await advanceActiveRidersMovement({ stepMeters: 500 });

    const check = await pool.query(
      `SELECT o.status, o.picked_up_at, o.delivered_at, r.current_latitude, r.current_longitude
       FROM orders o
       JOIN riders r ON r.id = o.rider_id
       WHERE o.id = $1`,
      [orderId]
    );
    assert.equal(check.rows[0].status, "picked_up");
    assert.ok(check.rows[0].picked_up_at);
    assert.equal(check.rows[0].delivered_at, null);
    assert.equal(check.rows[0].current_latitude, STORE_LAT);
    assert.equal(check.rows[0].current_longitude, STORE_LNG);

    // Clean up order to delivered before exit
    await advanceActiveRidersMovement({ stepMeters: 500 });
  });

  it("enforces PostgreSQL assignment consistency constraint and 2-active-order trigger", async () => {
    // Missing rider_id on rider_assigned violates chk_orders_rider_assignment_consistency
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO orders (
             store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
           )
           VALUES ($1, NULL, 'Invalid State', $2, $3, 100, 'rider_assigned')`,
          [storeId, CUSTOMER_LAT, CUSTOMER_LNG]
        ),
      (err) => err.code === "23514"
    );

    // Insert 2 active orders for rider2, then verify 3rd active insert triggers check_violation
    const a1 = await pool.query(
      `INSERT INTO orders (
         store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
       )
       VALUES ($1, $2, 'Cap 1', $3, $4, 100, 'rider_assigned')
       RETURNING id`,
      [storeId, rider2.id, CUSTOMER_LAT, CUSTOMER_LNG]
    );
    createdOrderIds.push(a1.rows[0].id);

    const a2 = await pool.query(
      `INSERT INTO orders (
         store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
       )
       VALUES ($1, $2, 'Cap 2', $3, $4, 100, 'picked_up')
       RETURNING id`,
      [storeId, rider2.id, CUSTOMER_LAT, CUSTOMER_LNG]
    );
    createdOrderIds.push(a2.rows[0].id);

    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO orders (
             store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
           )
           VALUES ($1, $2, 'Cap 3 Overflow', $3, $4, 100, 'rider_assigned')`,
          [storeId, rider2.id, CUSTOMER_LAT, CUSTOMER_LNG]
        ),
      (err) => err.code === "23514" && /maximum of 2 active orders/i.test(err.message)
    );
  });
});
