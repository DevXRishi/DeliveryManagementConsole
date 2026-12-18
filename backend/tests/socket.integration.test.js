import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { io as ioClient } from "socket.io-client";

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

const TEST_SECRET = "socket-integration-jwt-secret-at-least-32";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");
const { createSocketServer } = await import("../src/realtime/socketServer.js");
const { SOCKET_EVENTS } = await import("../src/realtime/socketEvents.js");
const {
  advanceActiveRidersMovement,
  assignQueuedAcceptedOrders,
  cancelExpiredPlacedOrders,
} = await import("../src/services/orderService.js");

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const STORE_LAT = -72.0;
const STORE_LNG = 120.0;

const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let server;
let socketServer;
let baseUrl;
let adminToken;
let rider1Token;
let rider2Token;
let inactiveToken;
let storeId;
let rider1;
let rider2;

async function createUser(name, prefix, role, isActive = true) {
  const hash = await bcrypt.hash("SocketTestPass!123", 10);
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

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const client = ioClient(baseUrl, {
      auth: token ? { token } : {},
      transports: ["websocket"],
      reconnection: false,
      timeout: 3000,
    });

    const onConnect = () => {
      cleanup();
      resolve(client);
    };
    const onError = (err) => {
      cleanup();
      client.disconnect();
      reject(err);
    };
    function cleanup() {
      client.off("connect", onConnect);
      client.off("connect_error", onError);
    }

    client.on("connect", onConnect);
    client.on("connect_error", onError);
  });
}

function collectEvents(socket, eventNames) {
  const received = [];
  for (const name of eventNames) {
    socket.on(name, (payload) => {
      received.push({ event: name, payload });
    });
  }
  return received;
}

async function waitForCondition(predicate, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Timed out waiting for socket events");
}

describe("Socket.IO Authentication, Scoping, and Lifecycle Events (PostgreSQL)", () => {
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

    const adminUserId = await createUser("Socket Admin", "sock-admin", "admin", true);
    const r1UserId = await createUser("Socket Rider 1", "sock-r1", "rider", true);
    const r2UserId = await createUser("Socket Rider 2", "sock-r2", "rider", true);
    const inactiveUserId = await createUser(
      "Socket Inactive",
      "sock-inactive",
      "admin",
      false
    );

    rider1 = await createRider(r1UserId, -71.999, 120.0, true);
    rider2 = await createRider(r2UserId, -72.05, 120.0, true);

    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, 'Socket Test Store', $2, $3)
       RETURNING id`,
      [`Socket Store ${runId}`, STORE_LAT, STORE_LNG]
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
    inactiveToken = jwt.sign(
      { sub: String(inactiveUserId), role: "admin" },
      TEST_SECRET,
      { expiresIn: "1h" }
    );

    server = http.createServer(app);
    socketServer = createSocketServer(server);

    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (socketServer) {
      await socketServer.close();
    }
    if (server?.listening) {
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

  it("rejects missing, invalid, expired, and inactive socket handshakes", async () => {
    await assert.rejects(() => connectSocket(null), /Authentication required/);
    await assert.rejects(() => connectSocket("invalid.jwt.token"), /Invalid or expired token/);

    const expiredToken = jwt.sign(
      { sub: String(createdUserIds[0]), role: "admin" },
      TEST_SECRET,
      { expiresIn: "-1s" }
    );
    await assert.rejects(() => connectSocket(expiredToken), /Invalid or expired token/);
    await assert.rejects(() => connectSocket(inactiveToken), /Account is inactive/);
  });

  it("scopes order and rider lifecycle events properly and never leaks between riders", async () => {
    const allEvents = Object.values(SOCKET_EVENTS);
    const adminSock = await connectSocket(adminToken);
    const rider1Sock = await connectSocket(rider1Token);
    const rider2Sock = await connectSocket(rider2Token);

    const adminLog = collectEvents(adminSock, allEvents);
    const rider1Log = collectEvents(rider1Sock, allEvents);
    const rider2Log = collectEvents(rider2Sock, allEvents);

    try {
      // Failed create must emit ZERO socket events
      const badCreate = await fetch(`${baseUrl}/api/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ storeId: 99999999, customerName: "Bad", customerLatitude: 21, customerLongitude: 79, amount: 100 }),
      });
      assert.equal(badCreate.status, 404);
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(adminLog.length, 0);

      // Valid order creation -> admin only
      const createRes = await fetch(`${baseUrl}/api/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          storeId,
          customerName: "Socket Customer",
          customerLatitude: -72.001,
          customerLongitude: 120.0,
          amount: 210,
        }),
      });
      assert.equal(createRes.status, 201);
      const orderId = (await createRes.json()).order.id;
      createdOrderIds.push(orderId);

      await waitForCondition(() =>
        adminLog.some(
          (e) => e.event === SOCKET_EVENTS.ORDER_CREATED && e.payload.orderId === orderId
        )
      );

      // Accept -> assigns rider1 (nearest)
      const acceptRes = await fetch(`${baseUrl}/api/orders/${orderId}/accept`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(acceptRes.status, 200);

      await waitForCondition(() =>
        rider1Log.some(
          (e) => e.event === SOCKET_EVENTS.ORDER_ASSIGNED && e.payload.orderId === orderId
        )
      );

      // Worker movement -> pickup & delivery
      await advanceActiveRidersMovement({ stepMeters: 500 });
      await advanceActiveRidersMovement({ stepMeters: 500 });

      await waitForCondition(
        () =>
          adminLog.some(
            (e) => e.event === SOCKET_EVENTS.ORDER_DELIVERED && e.payload.orderId === orderId
          ) &&
          rider1Log.some(
            (e) => e.event === SOCKET_EVENTS.ORDER_DELIVERED && e.payload.orderId === orderId
          )
      );

      // Rider availability change -> emits once when changed, zero times if repeated unchanged
      const offlineRes = await fetch(`${baseUrl}/api/riders/${rider1.id}/availability`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rider1Token}`,
        },
        body: JSON.stringify({ isOnline: false }),
      });
      assert.equal(offlineRes.status, 200);

      const repeatOffline = await fetch(`${baseUrl}/api/riders/${rider1.id}/availability`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rider1Token}`,
        },
        body: JSON.stringify({ isOnline: false }),
      });
      assert.equal(repeatOffline.status, 200);

      await waitForCondition(() =>
        rider1Log.some((e) => e.event === SOCKET_EVENTS.RIDER_AVAILABILITY_CHANGED)
      );
      await new Promise((r) => setTimeout(r, 80));

      const r1AvailEvents = rider1Log.filter(
        (e) => e.event === SOCKET_EVENTS.RIDER_AVAILABILITY_CHANGED
      );
      assert.equal(r1AvailEvents.length, 1);
      assert.equal(r1AvailEvents[0].payload.isOnline, false);

      // Restore rider1 online cleanly
      await fetch(`${baseUrl}/api/riders/${rider1.id}/availability`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rider1Token}`,
        },
        body: JSON.stringify({ isOnline: true }),
      });

      // Assert Admin received complete event set for orderId and rider2 received ZERO rider1/admin events
      assert.equal(
        adminLog.some((e) => e.event === SOCKET_EVENTS.ORDER_ACCEPTED && e.payload.orderId === orderId),
        true
      );
      assert.equal(
        adminLog.some((e) => e.event === SOCKET_EVENTS.ORDER_ASSIGNED && e.payload.orderId === orderId),
        true
      );
      assert.equal(
        adminLog.some((e) => e.event === SOCKET_EVENTS.ORDER_PICKED_UP && e.payload.orderId === orderId),
        true
      );
      assert.equal(
        adminLog.some((e) => e.event === SOCKET_EVENTS.RIDER_LOCATION_UPDATED && e.payload.riderId === rider1.id),
        true
      );
      assert.equal(
        rider1Log.some((e) => e.event === SOCKET_EVENTS.ORDER_CREATED),
        false
      );
      assert.equal(
        rider1Log.some((e) => e.event === SOCKET_EVENTS.ORDER_ACCEPTED),
        false
      );
      assert.equal(rider2Log.length, 0);

      // Verify no sensitive fields leaked in emitted payloads
      for (const entry of [...adminLog, ...rider1Log]) {
        assert.equal("passwordHash" in entry.payload, false);
        assert.equal("password_hash" in entry.payload, false);
        assert.equal("email" in entry.payload, false);
        assert.equal("token" in entry.payload, false);
      }
    } finally {
      adminSock.disconnect();
      rider1Sock.disconnect();
      rider2Sock.disconnect();
    }
  });

  it("emits worker auto-cancel and queued-dispatch events after DB commit", async () => {
    const allEvents = Object.values(SOCKET_EVENTS);
    const adminSock = await connectSocket(adminToken);
    const rider1Sock = await connectSocket(rider1Token);

    const adminLog = collectEvents(adminSock, allEvents);
    const rider1Log = collectEvents(rider1Sock, allEvents);

    try {
      // Insert expired placed order and run auto-cancel worker service
      const expRes = await pool.query(
        `INSERT INTO orders (
           store_id, rider_id, customer_name, customer_latitude, customer_longitude,
           amount, status, created_at
         )
         VALUES ($1, NULL, 'Expired Socket Order', -72.002, 120.0, 180, 'placed', NOW() - INTERVAL '180 seconds')
         RETURNING id`,
        [storeId]
      );
      const expiredOrderId = expRes.rows[0].id;
      createdOrderIds.push(expiredOrderId);

      const cancelOutcome = await cancelExpiredPlacedOrders({ timeoutSeconds: 120 });
      assert.ok(cancelOutcome.cancelledOrderIds.includes(expiredOrderId));

      await waitForCondition(() =>
        adminLog.some(
          (e) =>
            e.event === SOCKET_EVENTS.ORDER_CANCELLED &&
            e.payload.orderId === expiredOrderId
        )
      );

      // Insert accepted queued order and dispatch via assignQueuedAcceptedOrders
      const queuedRes = await pool.query(
        `INSERT INTO orders (
           store_id, rider_id, customer_name, customer_latitude, customer_longitude,
           amount, status, accepted_at
         )
         VALUES ($1, NULL, 'Queued Socket Order', -72.002, 120.0, 220, 'accepted', NOW())
         RETURNING id`,
        [storeId]
      );
      const queuedOrderId = queuedRes.rows[0].id;
      createdOrderIds.push(queuedOrderId);

      const dispatchOutcome = await assignQueuedAcceptedOrders();
      assert.ok(dispatchOutcome.assignedOrderIds.includes(queuedOrderId));

      await waitForCondition(
        () =>
          adminLog.some(
            (e) =>
              e.event === SOCKET_EVENTS.ORDER_ASSIGNED &&
              e.payload.orderId === queuedOrderId
          ) &&
          rider1Log.some(
            (e) =>
              e.event === SOCKET_EVENTS.ORDER_ASSIGNED &&
              e.payload.orderId === queuedOrderId
          )
      );

      // Clean up queuedOrderId to delivered
      await advanceActiveRidersMovement({ stepMeters: 500 });
      await advanceActiveRidersMovement({ stepMeters: 500 });
    } finally {
      adminSock.disconnect();
      rider1Sock.disconnect();
    }
  });
});
