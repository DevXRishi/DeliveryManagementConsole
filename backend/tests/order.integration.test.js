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

const TEST_SECRET = "order-integration-test-jwt-secret-32-chars";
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
let rider1Token;
let rider2Token;
let noProfileRiderToken;

let storeId;
let rider1Id;
let rider2Id;
let rider1AssignedOrderId;
let rider1PickedUpOrderId;
let rider2AssignedOrderId;
let placedOrderId;

describe("Order API integration (PostgreSQL)", () => {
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

    const hash = await bcrypt.hash("OrderTestPass!123", 10);

    const createUser = async (name, email, role) => {
      const res = await pool.query(
        `INSERT INTO users (name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id`,
        [name, email, hash, role]
      );
      createdUserIds.push(res.rows[0].id);
      return res.rows[0].id;
    };

    const createRider = async (userId, lat, lng) => {
      const res = await pool.query(
        `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id`,
        [userId, lat, lng]
      );
      createdRiderIds.push(res.rows[0].id);
      return res.rows[0].id;
    };

    const adminUserId = await createUser(
      "Order Test Admin",
      `order-admin-${runId}@example.test`,
      "admin"
    );
    const rider1UserId = await createUser(
      "Order Rider One",
      `order-rider1-${runId}@example.test`,
      "rider"
    );
    const rider2UserId = await createUser(
      "Order Rider Two",
      `order-rider2-${runId}@example.test`,
      "rider"
    );
    const noProfileUserId = await createUser(
      "Order Rider No Profile",
      `order-noprofile-${runId}@example.test`,
      "rider"
    );

    rider1Id = await createRider(rider1UserId, 12.9716, 77.5946);
    rider2Id = await createRider(rider2UserId, 12.9352, 77.6245);

    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, 12.975, 77.605)
       RETURNING id`,
      [`Order Test Store ${runId}`, "100 Residency Rd"]
    );
    storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);

    const seedOrder = async (riderId, status, customerName) => {
      const res = await pool.query(
        `INSERT INTO orders (
           store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
         )
         VALUES ($1, $2, $3, 12.981, 77.612, 320.50, $4)
         RETURNING id`,
        [storeId, riderId, customerName, status]
      );
      createdOrderIds.push(res.rows[0].id);
      return res.rows[0].id;
    };

    rider1AssignedOrderId = await seedOrder(
      rider1Id,
      "rider_assigned",
      "R1 Assigned Customer"
    );
    rider1PickedUpOrderId = await seedOrder(
      rider1Id,
      "picked_up",
      "R1 PickedUp Customer"
    );
    rider2AssignedOrderId = await seedOrder(
      rider2Id,
      "rider_assigned",
      "R2 Assigned Customer"
    );

    adminToken = jwt.sign(
      { sub: String(adminUserId), role: "admin" },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    rider1Token = jwt.sign(
      { sub: String(rider1UserId), role: "rider", riderId: rider1Id },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    rider2Token = jwt.sign(
      { sub: String(rider2UserId), role: "rider", riderId: rider2Id },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    noProfileRiderToken = jwt.sign(
      { sub: String(noProfileUserId), role: "rider" },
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

  it("rejects unauthenticated requests to all order endpoints with 401", async () => {
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeId,
        customerName: "Guest",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 150,
      }),
    });
    assert.equal(createRes.status, 401);

    const listRes = await fetch(`${baseUrl}/api/orders`);
    assert.equal(listRes.status, 401);

    const detailRes = await fetch(
      `${baseUrl}/api/orders/${rider1AssignedOrderId}`
    );
    assert.equal(detailRes.status, 401);
  });

  it("forbids riders from creating orders (403)", async () => {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rider1Token}`,
      },
      body: JSON.stringify({
        storeId,
        customerName: "Attempt",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 150,
      }),
    });
    assert.equal(res.status, 403);
  });

  it("creates an order for admin with server-enforced placed status and null riderId", async () => {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        storeId,
        customerName: "  Asha Rao  ",
        customerLatitude: "12.985",
        customerLongitude: 77.615,
        amount: 499.954,
        // Attempt to override server-controlled fields
        status: "delivered",
        riderId: rider1Id,
        acceptedAt: "2020-01-01T00:00:00.000Z",
        deliveredAt: "2020-01-01T00:10:00.000Z",
        cancelReason: "tampered",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.order.id > 0);
    placedOrderId = body.order.id;
    createdOrderIds.push(placedOrderId);

    assert.equal(body.order.storeId, storeId);
    assert.equal(body.order.store.name, `Order Test Store ${runId}`);
    assert.equal(body.order.customerName, "Asha Rao");
    assert.equal(body.order.customerLatitude, 12.985);
    assert.equal(body.order.customerLongitude, 77.615);
    assert.equal(body.order.amount, 499.95);
    assert.equal(body.order.status, "placed");
    assert.equal(body.order.riderId, null);
    assert.equal(body.order.rider, null);
    assert.equal(body.order.acceptedAt, null);
    assert.equal(body.order.deliveredAt, null);
    assert.equal(body.order.cancelReason, null);
  });

  it("rejects invalid order inputs (400) and nonexistent store (404)", async () => {
    const badPayloads = [
      [],
      {},
      {
        storeId: "abc",
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 100,
      },
      {
        storeId: 0,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 100,
      },
      {
        storeId,
        customerName: "   ",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 100,
      },
      {
        storeId,
        customerName: "a".repeat(101),
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 100,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: 90.1,
        customerLongitude: 77.6,
        amount: 100,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: null,
        customerLongitude: 77.6,
        amount: 100,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: -180.1,
        amount: 100,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 0,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 0.001,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: -50,
      },
      {
        storeId,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 100000000,
      },
    ];

    for (const payload of badPayloads) {
      const res = await fetch(`${baseUrl}/api/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.equal("stack" in body, false);
    }

    const missingStoreRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        storeId: 99999999,
        customerName: "Asha",
        customerLatitude: 12.98,
        customerLongitude: 77.6,
        amount: 120,
      }),
    });
    assert.equal(missingStoreRes.status, 404);
    assert.deepEqual(await missingStoreRes.json(), {
      success: false,
      message: "Store not found",
    });
  });

  it("allows admin to list all orders, filter by status, and rejects invalid status filters", async () => {
    const allRes = await fetch(`${baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(allRes.status, 200);
    const allBody = await allRes.json();
    assert.equal(allBody.success, true);

    const allIds = allBody.orders.map((o) => o.id);
    assert.ok(allIds.includes(placedOrderId));
    assert.ok(allIds.includes(rider1AssignedOrderId));
    assert.ok(allIds.includes(rider2AssignedOrderId));

    const filteredRes = await fetch(`${baseUrl}/api/orders?status=picked_up`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(filteredRes.status, 200);
    const filteredBody = await filteredRes.json();
    assert.ok(filteredBody.orders.every((o) => o.status === "picked_up"));
    assert.ok(
      filteredBody.orders.some((o) => o.id === rider1PickedUpOrderId)
    );

    for (const badStatus of ["", "unknown", "placed&status=accepted"]) {
      const badRes = await fetch(
        `${baseUrl}/api/orders?status=${badStatus}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      assert.equal(badRes.status, 400);
    }
  });

  it("restricts rider listing to own orders and ignores query overrides", async () => {
    const res = await fetch(
      `${baseUrl}/api/orders?riderId=${rider2Id}&userId=1`,
      {
        headers: { Authorization: `Bearer ${rider1Token}` },
      }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);

    const ids = body.orders.map((o) => o.id);
    assert.ok(ids.includes(rider1AssignedOrderId));
    assert.ok(ids.includes(rider1PickedUpOrderId));
    assert.equal(ids.includes(rider2AssignedOrderId), false);
    assert.equal(ids.includes(placedOrderId), false);
    assert.ok(body.orders.every((o) => o.riderId === rider1Id));

    // Optional status filter still works within rider's own orders
    const filteredRes = await fetch(
      `${baseUrl}/api/orders?status=rider_assigned`,
      {
        headers: { Authorization: `Bearer ${rider1Token}` },
      }
    );
    assert.equal(filteredRes.status, 200);
    const filteredBody = await filteredRes.json();
    assert.deepEqual(
      filteredBody.orders.map((o) => o.id),
      [rider1AssignedOrderId]
    );

    // Rider without profile is rejected
    const noProfileRes = await fetch(`${baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${noProfileRiderToken}` },
    });
    assert.equal(noProfileRes.status, 403);
  });

  it("enforces order detail access, ownership, 400/404 handling, and safe response fields", async () => {
    // Admin can view any order including history
    const adminDetail = await fetch(`${baseUrl}/api/orders/${placedOrderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminDetail.status, 200);
    const adminBody = await adminDetail.json();
    assert.equal(adminBody.order.id, placedOrderId);
    assert.ok(Array.isArray(adminBody.order.statusHistory));
    assert.equal(adminBody.order.statusHistory[0].toStatus, "placed");

    // Rider can view own order without sensitive fields
    const riderOwn = await fetch(
      `${baseUrl}/api/orders/${rider1AssignedOrderId}`,
      {
        headers: { Authorization: `Bearer ${rider1Token}` },
      }
    );
    assert.equal(riderOwn.status, 200);
    const riderOwnBody = await riderOwn.json();
    assert.equal(riderOwnBody.order.id, rider1AssignedOrderId);
    assert.equal("password_hash" in riderOwnBody.order, false);
    assert.equal("passwordHash" in riderOwnBody.order, false);
    assert.equal("email" in riderOwnBody.order.rider, false);

    // Rider gets 403 for another rider's order and unassigned orders (without disclosure)
    const otherRiderOrder = await fetch(
      `${baseUrl}/api/orders/${rider2AssignedOrderId}`,
      {
        headers: { Authorization: `Bearer ${rider1Token}` },
      }
    );
    assert.equal(otherRiderOrder.status, 403);
    const otherBody = await otherRiderOrder.json();
    assert.equal(otherBody.success, false);
    assert.equal("order" in otherBody, false);

    const unassignedOrder = await fetch(
      `${baseUrl}/api/orders/${placedOrderId}`,
      {
        headers: { Authorization: `Bearer ${rider1Token}` },
      }
    );
    assert.equal(unassignedOrder.status, 403);

    // Invalid IDs return 400 and missing orders return 404
    for (const badId of ["0", "-1", "1.5", "abc", "9999999999999"]) {
      const badRes = await fetch(`${baseUrl}/api/orders/${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(badRes.status, 400);
    }

    const missingRes = await fetch(`${baseUrl}/api/orders/99999999`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(missingRes.status, 404);
    assert.deepEqual(await missingRes.json(), {
      success: false,
      message: "Order not found",
    });
  });
});
