import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";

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

const { default: pool } = await import("../src/config/db.js");
const { haversineDistanceMeters, stepTowardsCoordinate } = await import(
  "../src/utils/geo.js"
);
const {
  advanceActiveRidersMovement,
  assignQueuedAcceptedOrders,
} = await import("../src/services/orderService.js");
const { getMovementConfig, startRiderMovementWorker } = await import(
  "../src/workers/riderMovementWorker.js"
);

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let store1Id;
let store2Id;

async function createTestUser(name, emailPrefix, isActive = true) {
  const hash = await bcrypt.hash("MovementTestPass!123", 10);
  const res = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'rider', $4)
     RETURNING id`,
    [name, `${emailPrefix}-${runId}@example.test`, hash, isActive]
  );
  createdUserIds.push(res.rows[0].id);
  return res.rows[0].id;
}

async function createTestRider(userId, lat, lng, isOnline = true) {
  const res = await pool.query(
    `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [userId, lat, lng, isOnline]
  );
  createdRiderIds.push(res.rows[0].id);
  return res.rows[0].id;
}

async function createTestOrder({
  storeId = store1Id,
  riderId = null,
  status = "placed",
  customerLat = 21.151,
  customerLng = 79.088,
  acceptedAt = null,
  assignedAt = null,
} = {}) {
  const res = await pool.query(
    `INSERT INTO orders (
       store_id,
       rider_id,
       customer_name,
       customer_latitude,
       customer_longitude,
       amount,
       status,
       accepted_at,
       assigned_at
     )
     VALUES ($1, $2, $3, $4, $5, 350.00, $6, $7, $8)
     RETURNING id`,
    [
      storeId,
      riderId,
      `Move Test ${runId}`,
      customerLat,
      customerLng,
      status,
      acceptedAt,
      assignedAt,
    ]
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
       VALUES ($1, 'placed', $2, 'Test setup')`,
      [orderId, status]
    );
  }

  return orderId;
}

async function setRiderPosition(riderId, lat, lng, isOnline = true) {
  await pool.query(
    `UPDATE riders
     SET current_latitude = $1,
         current_longitude = $2,
         is_online = $3,
         updated_at = NOW()
     WHERE id = $4`,
    [lat, lng, isOnline, riderId]
  );
}

async function cleanupSubtestState({ orderIds = [], riderIds = [] } = {}) {
  if (orderIds.length > 0) {
    await pool.query(
      `UPDATE orders
       SET status = 'delivered', delivered_at = COALESCE(delivered_at, NOW())
       WHERE id = ANY($1::int[]) AND status IN ('rider_assigned', 'picked_up')`,
      [orderIds]
    );
    await pool.query(
      `UPDATE orders
       SET status = 'cancelled', cancel_reason = 'Test cleanup', cancelled_at = NOW(), rider_id = NULL
       WHERE id = ANY($1::int[]) AND status = 'accepted'`,
      [orderIds]
    );
  }
  if (riderIds.length > 0) {
    await pool.query(
      `UPDATE riders SET is_online = FALSE WHERE id = ANY($1::int[])`,
      [riderIds]
    );
  }
}

describe("Rider Movement & Queued Dispatch Integration (PostgreSQL)", () => {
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

    const s1 = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, 21.145, 79.082)
       RETURNING id`,
      [`Move Store 1 ${runId}`, "Dharampeth, Nagpur"]
    );
    store1Id = s1.rows[0].id;
    createdStoreIds.push(store1Id);

    const s2 = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, 21.160, 79.095)
       RETURNING id`,
      [`Move Store 2 ${runId}`, "Sadar, Nagpur"]
    );
    store2Id = s2.rows[0].id;
    createdStoreIds.push(store2Id);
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

    await pool.end();
  });

  it("moves toward store, snaps and transitions to picked_up at store, then moves toward customer and delivers on subsequent ticks", async () => {
    const subtestRiderIds = [];
    const subtestOrderIds = [];

    try {
      const userId = await createTestUser("Move Lifecycle Rider", "move-life");
      // Place rider ~250m from store1 (21.145, 79.082); customer is ~260m further (21.1473, 79.082)
      const riderId = await createTestRider(userId, 21.14275, 79.082, true);
      subtestRiderIds.push(riderId);
      const idleUserId = await createTestUser("Idle Rider", "move-idle");
      const idleRiderId = await createTestRider(idleUserId, 21.11, 79.06, true);
      subtestRiderIds.push(idleRiderId);

      const idleOrderId = await createTestOrder({
        storeId: store1Id,
        riderId: null,
        status: "placed",
      });
      subtestOrderIds.push(idleOrderId);

      const orderId = await createTestOrder({
        storeId: store1Id,
        riderId,
        status: "rider_assigned",
        customerLat: 21.1473,
        customerLng: 79.082,
        acceptedAt: new Date(Date.now() - 20_000),
        assignedAt: new Date(Date.now() - 10_000),
      });
      subtestOrderIds.push(orderId);

      // Tick 1 (150m): moves closer to store without premature pickup; idle rider stays unmoved
      const tick1 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick1.movedRiders, 1);
      assert.equal(tick1.pickedUpCount, 0);
      assert.equal(tick1.deliveredCount, 0);

      const afterTick1 = await pool.query(
        `SELECT r.current_latitude, r.current_longitude, o.status, o.picked_up_at
         FROM riders r
         JOIN orders o ON o.rider_id = r.id
         WHERE r.id = $1 AND o.id = $2`,
        [riderId, orderId]
      );
      assert.equal(afterTick1.rows[0].status, "rider_assigned");
      assert.equal(afterTick1.rows[0].picked_up_at, null);
      const movedTick1 = haversineDistanceMeters(
        21.14275,
        79.082,
        afterTick1.rows[0].current_latitude,
        afterTick1.rows[0].current_longitude
      );
      assert.ok(movedTick1 > 149 && movedTick1 <= 150.5);

      const idleCheck = await pool.query(
        `SELECT current_latitude, current_longitude FROM riders WHERE id = $1`,
        [idleRiderId]
      );
      assert.equal(idleCheck.rows[0].current_latitude, 21.11);
      assert.equal(idleCheck.rows[0].current_longitude, 79.06);

      // Tick 2 (150m): arrives at store -> snaps to (21.145, 79.082), picked_up, stops for tick
      const tick2 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick2.movedRiders, 1);
      assert.equal(tick2.pickedUpCount, 1);
      assert.equal(tick2.deliveredCount, 0);

      const afterTick2 = await pool.query(
        `SELECT r.current_latitude, r.current_longitude, o.status, o.picked_up_at, o.delivered_at
         FROM riders r
         JOIN orders o ON o.rider_id = r.id
         WHERE r.id = $1 AND o.id = $2`,
        [riderId, orderId]
      );
      assert.equal(afterTick2.rows[0].current_latitude, 21.145);
      assert.equal(afterTick2.rows[0].current_longitude, 79.082);
      assert.equal(afterTick2.rows[0].status, "picked_up");
      assert.ok(afterTick2.rows[0].picked_up_at);
      assert.equal(afterTick2.rows[0].delivered_at, null);

      // Tick 3 (150m): moves toward customer without delivering yet
      const tick3 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick3.movedRiders, 1);
      assert.equal(tick3.pickedUpCount, 0);
      assert.equal(tick3.deliveredCount, 0);

      const afterTick3 = await pool.query(
        `SELECT r.current_latitude, o.status FROM riders r JOIN orders o ON o.rider_id = r.id WHERE r.id = $1 AND o.id = $2`,
        [riderId, orderId]
      );
      assert.equal(afterTick3.rows[0].status, "picked_up");
      assert.ok(
        afterTick3.rows[0].current_latitude > 21.145 &&
          afterTick3.rows[0].current_latitude < 21.1473
      );

      // Tick 4 (150m): reaches customer -> snaps to (21.1473, 79.082) & transitions to delivered
      const tick4 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick4.movedRiders, 1);
      assert.equal(tick4.deliveredCount, 1);

      const afterTick4 = await pool.query(
        `SELECT r.current_latitude, r.current_longitude, o.status, o.picked_up_at, o.delivered_at
         FROM riders r
         JOIN orders o ON o.rider_id = r.id
         WHERE r.id = $1 AND o.id = $2`,
        [riderId, orderId]
      );
      assert.equal(afterTick4.rows[0].current_latitude, 21.1473);
      assert.equal(afterTick4.rows[0].current_longitude, 79.082);
      assert.equal(afterTick4.rows[0].status, "delivered");
      assert.ok(afterTick4.rows[0].delivered_at);
      assert.ok(
        afterTick4.rows[0].delivered_at >= afterTick4.rows[0].picked_up_at
      );

      // Repeated run does not move rider or duplicate transitions/history
      const tick5 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick5.movedRiders, 0);
      assert.equal(tick5.pickedUpCount, 0);
      assert.equal(tick5.deliveredCount, 0);

      const historyRes = await pool.query(
        `SELECT from_status, to_status, changed_by, note, changed_at
         FROM order_status_history
         WHERE order_id = $1
         ORDER BY changed_at ASC, id ASC`,
        [orderId]
      );
      assert.deepEqual(
        historyRes.rows.map((h) => `${h.from_status}->${h.to_status}`),
        [
          "null->placed",
          "placed->rider_assigned",
          "rider_assigned->picked_up",
          "picked_up->delivered",
        ]
      );
      assert.equal(historyRes.rows[2].changed_by, null);
      assert.equal(historyRes.rows[3].changed_by, null);
      assert.equal(
        historyRes.rows[2].changed_at.getTime(),
        afterTick4.rows[0].picked_up_at.getTime()
      );
      assert.equal(
        historyRes.rows[3].changed_at.getTime(),
        afterTick4.rows[0].delivered_at.getTime()
      );

      // Keep idleOrderId clean reference unused assertion check
      const idleOrderRow = await pool.query(
        `SELECT status FROM orders WHERE id = $1`,
        [idleOrderId]
      );
      assert.equal(idleOrderRow.rows[0].status, "placed");
    } finally {
      await cleanupSubtestState({
        orderIds: subtestOrderIds,
        riderIds: subtestRiderIds,
      });
    }
  });

  it("handles two active orders in FIFO order and continues moving offline riders with active orders", async () => {
    const subtestOrderIds = [];
    const subtestRiderIds = [];

    try {
      const userId = await createTestUser("FIFO Offline Rider", "move-fifo");
      // Offline rider starting near store1 (21.145, 79.082)
      const riderId = await createTestRider(userId, 21.145, 79.082, false);
      subtestRiderIds.push(riderId);

      // Order 1 (older assigned_at): already picked_up heading to customer (21.1458, 79.082, ~89m away)
      const olderOrderId = await createTestOrder({
        storeId: store1Id,
        riderId,
        status: "picked_up",
        customerLat: 21.1458,
        customerLng: 79.082,
        acceptedAt: new Date(Date.now() - 60_000),
        assignedAt: new Date(Date.now() - 50_000),
      });
      subtestOrderIds.push(olderOrderId);

      // Order 2 (newer assigned_at): rider_assigned at store2 (21.160, 79.095)
      const newerOrderId = await createTestOrder({
        storeId: store2Id,
        riderId,
        status: "rider_assigned",
        customerLat: 21.161,
        customerLng: 79.095,
        acceptedAt: new Date(Date.now() - 30_000),
        assignedAt: new Date(Date.now() - 20_000),
      });
      subtestOrderIds.push(newerOrderId);

      // Tick 1: even though offline, delivers olderOrderId first; newerOrderId remains rider_assigned
      const tick1 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick1.deliveredCount, 1);
      assert.equal(tick1.pickedUpCount, 0);

      const state1 = await pool.query(
        `SELECT id, status FROM orders WHERE id = ANY($1::int[])`,
        [[olderOrderId, newerOrderId]]
      );
      const byId1 = new Map(state1.rows.map((r) => [r.id, r.status]));
      assert.equal(byId1.get(olderOrderId), "delivered");
      assert.equal(byId1.get(newerOrderId), "rider_assigned");

      const pos1 = await pool.query(
        `SELECT current_latitude, current_longitude FROM riders WHERE id = $1`,
        [riderId]
      );
      assert.equal(pos1.rows[0].current_latitude, 21.1458);
      assert.equal(pos1.rows[0].current_longitude, 79.082);

      // Tick 2: now newerOrderId becomes target and rider moves northeast toward store2 (21.160, 79.095)
      const tick2 = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(tick2.movedRiders, 1);

      const pos2 = await pool.query(
        `SELECT current_latitude, current_longitude FROM riders WHERE id = $1`,
        [riderId]
      );
      assert.ok(pos2.rows[0].current_latitude > 21.1458);
      assert.ok(pos2.rows[0].current_longitude > 79.082);
    } finally {
      await cleanupSubtestState({
        orderIds: subtestOrderIds,
        riderIds: subtestRiderIds,
      });
    }
  });

  it("dispatches queued accepted orders FIFO when capacity frees up and respects eligibility and 2-order limit", async () => {
    const subtestRiderIds = [];
    const subtestOrderIds = [];

    try {
      const onlineUser1 = await createTestUser("Queue Rider 1", "q-r1", true);
      const onlineUser2 = await createTestUser("Queue Rider 2", "q-r2", true);
      const offlineUser = await createTestUser("Queue Offline", "q-off", true);
      const inactiveUser = await createTestUser("Queue Inactive", "q-inact", false);

      // onlineRider1 sits right at store1 (21.145, 79.082); onlineRider2 is farther (21.170, 79.110)
      // offlineRider & inactiveRider sit right at store1 too (must never be assigned)
      const onlineRider1Id = await createTestRider(onlineUser1, 21.145, 79.082, true);
      const onlineRider2Id = await createTestRider(onlineUser2, 21.17, 79.11, true);
      const offlineRiderId = await createTestRider(offlineUser, 21.145, 79.082, false);
      const inactiveRiderId = await createTestRider(inactiveUser, 21.145, 79.082, true);
      subtestRiderIds.push(
        onlineRider1Id,
        onlineRider2Id,
        offlineRiderId,
        inactiveRiderId
      );

      // Give onlineRider1 two active orders (one very close to customer for quick delivery) and onlineRider2 two active orders
      const r1DeliveryOrderId = await createTestOrder({
        storeId: store1Id,
        riderId: onlineRider1Id,
        status: "picked_up",
        customerLat: 21.1454,
        customerLng: 79.082,
        acceptedAt: new Date(Date.now() - 80_000),
        assignedAt: new Date(Date.now() - 70_000),
      });
      const r1SecondActiveId = await createTestOrder({
        storeId: store1Id,
        riderId: onlineRider1Id,
        status: "rider_assigned",
        customerLat: 21.15,
        customerLng: 79.09,
        acceptedAt: new Date(Date.now() - 60_000),
        assignedAt: new Date(Date.now() - 50_000),
      });
      const r2Active1 = await createTestOrder({
        storeId: store2Id,
        riderId: onlineRider2Id,
        status: "picked_up",
        customerLat: 21.19,
        customerLng: 79.13,
        acceptedAt: new Date(Date.now() - 60_000),
        assignedAt: new Date(Date.now() - 50_000),
      });
      const r2Active2 = await createTestOrder({
        storeId: store2Id,
        riderId: onlineRider2Id,
        status: "rider_assigned",
        customerLat: 21.19,
        customerLng: 79.13,
        acceptedAt: new Date(Date.now() - 55_000),
        assignedAt: new Date(Date.now() - 45_000),
      });
      const queuedOlderId = await createTestOrder({
        storeId: store1Id,
        riderId: null,
        status: "accepted",
        acceptedAt: new Date(Date.now() - 40_000),
      });
      const queuedNewerId = await createTestOrder({
        storeId: store1Id,
        riderId: null,
        status: "accepted",
        acceptedAt: new Date(Date.now() - 10_000),
      });
      subtestOrderIds.push(
        r1DeliveryOrderId,
        r1SecondActiveId,
        r2Active1,
        r2Active2,
        queuedOlderId,
        queuedNewerId
      );

      // With all online riders full (2/2), dispatch assigns 0 orders and keeps both accepted
      const fullDispatch = await assignQueuedAcceptedOrders({ batchSize: 20 });
      assert.equal(fullDispatch.assignedCount, 0);
      assert.deepEqual(fullDispatch.assignedOrderIds, []);

      // Advance movement 150m: onlineRider1 delivers r1DeliveryOrderId (2 -> 1 active slot)
      const moveRes = await advanceActiveRidersMovement({ stepMeters: 150 });
      assert.equal(moveRes.deliveredCount, 1);

      // Now queued dispatch assigns queuedOlderId (oldest FIFO) to onlineRider1 (now 2/2), leaving queuedNewerId accepted
      const nextDispatch = await assignQueuedAcceptedOrders({ batchSize: 20 });
      assert.equal(nextDispatch.assignedCount, 1);
      assert.deepEqual(nextDispatch.assignedOrderIds, [queuedOlderId]);

      const queueRows = await pool.query(
        `SELECT id, status, rider_id, assigned_at
         FROM orders
         WHERE id = ANY($1::int[])`,
        [[queuedOlderId, queuedNewerId]]
      );
      const qMap = new Map(queueRows.rows.map((r) => [r.id, r]));
      assert.equal(qMap.get(queuedOlderId).status, "rider_assigned");
      assert.equal(qMap.get(queuedOlderId).rider_id, onlineRider1Id);
      assert.ok(qMap.get(queuedOlderId).assigned_at);

      assert.equal(qMap.get(queuedNewerId).status, "accepted");
      assert.equal(qMap.get(queuedNewerId).rider_id, null);

      // Offline and inactive riders received zero orders
      const badRidersRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM orders WHERE rider_id = ANY($1::int[])`,
        [[offlineRiderId, inactiveRiderId]]
      );
      assert.equal(badRidersRes.rows[0].cnt, 0);

      const historyRes = await pool.query(
        `SELECT from_status, to_status, changed_by, note
         FROM order_status_history
         WHERE order_id = $1 AND to_status = 'rider_assigned'`,
        [queuedOlderId]
      );
      assert.equal(historyRes.rows.length, 1);
      assert.equal(historyRes.rows[0].from_status, "accepted");
      assert.equal(historyRes.rows[0].changed_by, null);
    } finally {
      await cleanupSubtestState({
        orderIds: subtestOrderIds,
        riderIds: subtestRiderIds,
      });
    }
  });

  it("prevents concurrent double movement and isolates per-rider failures", async () => {
    const subtestRiderIds = [];
    const subtestOrderIds = [];

    try {
      const u1 = await createTestUser("Race Rider 1", "race-r1", true);
      const u2 = await createTestUser("Race Rider 2", "race-r2", true);
      const rider1Id = await createTestRider(u1, 21.14, 79.082, true);
      const rider2Id = await createTestRider(u2, 21.138, 79.082, true);
      subtestRiderIds.push(rider1Id, rider2Id);

      const o1 = await createTestOrder({
        storeId: store1Id,
        riderId: rider1Id,
        status: "rider_assigned",
        assignedAt: new Date(Date.now() - 20_000),
      });
      const o2 = await createTestOrder({
        storeId: store1Id,
        riderId: rider2Id,
        status: "rider_assigned",
        assignedAt: new Date(Date.now() - 20_000),
      });
      subtestOrderIds.push(o1, o2);

      // Lock rider1 externally; concurrent movement should skip rider1 and move only rider2
      const lockClient = await pool.connect();
      let inTx = false;
      try {
        await lockClient.query("BEGIN");
        inTx = true;
        await lockClient.query(`SELECT id FROM riders WHERE id = $1 FOR UPDATE`, [
          rider1Id,
        ]);

        const skippedRun = await advanceActiveRidersMovement({ stepMeters: 150 });
        assert.equal(skippedRun.movedRiders, 1);

        await lockClient.query("COMMIT");
        inTx = false;
      } finally {
        if (inTx) {
          await lockClient.query("ROLLBACK").catch(() => {});
        }
        lockClient.release();
      }

      const rider1AfterSkip = await pool.query(
        `SELECT current_latitude FROM riders WHERE id = $1`,
        [rider1Id]
      );
      assert.equal(rider1AfterSkip.rows[0].current_latitude, 21.14);

      // Reset rider2 and verify the worker's in-process overlap guard prevents double movement
      await setRiderPosition(rider2Id, 21.138, 79.082, true);

      let signalFirstTickEntered;
      const firstTickEntered = new Promise((resolve) => {
        signalFirstTickEntered = resolve;
      });
      let releaseFirstTick;
      const allowFirstTickToProceed = new Promise((resolve) => {
        releaseFirstTick = resolve;
      });

      const guardWorker = startRiderMovementWorker({
        enabled: true,
        speedMetersPerSec: 2.5,
        tickMs: 60_000,
        moveTask: async ({ stepMeters }) => {
          signalFirstTickEntered();
          await allowFirstTickToProceed;
          return advanceActiveRidersMovement({ stepMeters });
        },
        dispatchTask: async () => ({ assignedCount: 0, assignedOrderIds: [] }),
      });

      let firstTickPromise;
      try {
        firstTickPromise = guardWorker.runOnce();
        await firstTickEntered;

        const overlappingTick = await guardWorker.runOnce();
        assert.equal(overlappingTick, null);

        releaseFirstTick();
        const firstTickResult = await firstTickPromise;
        assert.equal(firstTickResult.movement.movedRiders, 2);
      } finally {
        releaseFirstTick?.();
        if (firstTickPromise) {
          await firstTickPromise.catch(() => {});
        }
        await guardWorker.stop();
      }

      const posAfterRace = await pool.query(
        `SELECT id, current_latitude, current_longitude FROM riders WHERE id = ANY($1::int[])`,
        [[rider1Id, rider2Id]]
      );
      const startLatByRider = new Map([
        [rider1Id, 21.14],
        [rider2Id, 21.138],
      ]);
      for (const r of posAfterRace.rows) {
        const moved = haversineDistanceMeters(
          startLatByRider.get(r.id),
          79.082,
          r.current_latitude,
          r.current_longitude
        );
        assert.ok(moved > 149 && moved <= 150.5);
      }

      // Per-rider failure isolation: simulate failure on rider1's coordinates while rider2 succeeds
      const r1LatBeforeFail = posAfterRace.rows.find(
        (r) => r.id === rider1Id
      ).current_latitude;
      const r2LatBeforeFail = posAfterRace.rows.find(
        (r) => r.id === rider2Id
      ).current_latitude;

      const failResult = await advanceActiveRidersMovement({
        stepMeters: 150,
        stepFn: (curLat, curLng, targetLat, targetLng, maxStep) => {
          if (curLat === r1LatBeforeFail) {
            throw new Error("Simulated single-rider failure");
          }
          return stepTowardsCoordinate(curLat, curLng, targetLat, targetLng, maxStep);
        },
      });
      assert.deepEqual(failResult.failedRiderIds, [rider1Id]);
      assert.equal(failResult.movedRiders, 1);

      const posAfterFail = await pool.query(
        `SELECT id, current_latitude FROM riders WHERE id = ANY($1::int[])`,
        [[rider1Id, rider2Id]]
      );
      const pMap = new Map(posAfterFail.rows.map((r) => [r.id, r.current_latitude]));
      assert.equal(pMap.get(rider1Id), r1LatBeforeFail);
      assert.ok(pMap.get(rider2Id) > r2LatBeforeFail);
    } finally {
      await cleanupSubtestState({
        orderIds: subtestOrderIds,
        riderIds: subtestRiderIds,
      });
    }
  });
});

describe("Rider movement worker config & lifecycle", () => {
  it("validates environment variables including default 6.94 m/s speed, overrides, and invalid config rejection", () => {
    const defaults = getMovementConfig({});
    assert.deepEqual(defaults, {
      enabled: true,
      speedMetersPerSec: 6.94,
      tickMs: 1000,
    });

    const blankFallback = getMovementConfig({
      MOVEMENT_ENABLED: "  ",
      RIDER_SPEED_METERS_PER_SEC: "",
      MOVEMENT_TICK_MS: "  ",
    });
    assert.deepEqual(blankFallback, {
      enabled: true,
      speedMetersPerSec: 6.94,
      tickMs: 1000,
    });

    const prevSpeed = process.env.RIDER_SPEED_METERS_PER_SEC;
    const prevTick = process.env.MOVEMENT_TICK_MS;
    const prevEnabled = process.env.MOVEMENT_ENABLED;
    try {
      delete process.env.RIDER_SPEED_METERS_PER_SEC;
      delete process.env.MOVEMENT_TICK_MS;
      process.env.MOVEMENT_ENABLED = "false";

      const defaultWorker = startRiderMovementWorker();
      assert.equal(defaultWorker.config.speedMetersPerSec, 6.94);
      assert.equal(defaultWorker.config.tickMs, 1000);
      assert.equal(defaultWorker.config.stepMeters, 6.94);

      process.env.RIDER_SPEED_METERS_PER_SEC = "18.5";
      const overriddenWorker = startRiderMovementWorker();
      assert.equal(overriddenWorker.config.speedMetersPerSec, 18.5);
      assert.equal(overriddenWorker.config.tickMs, 1000);
      assert.equal(overriddenWorker.config.stepMeters, 18.5);
    } finally {
      if (prevSpeed === undefined) {
        delete process.env.RIDER_SPEED_METERS_PER_SEC;
      } else {
        process.env.RIDER_SPEED_METERS_PER_SEC = prevSpeed;
      }
      if (prevTick === undefined) {
        delete process.env.MOVEMENT_TICK_MS;
      } else {
        process.env.MOVEMENT_TICK_MS = prevTick;
      }
      if (prevEnabled === undefined) {
        delete process.env.MOVEMENT_ENABLED;
      } else {
        process.env.MOVEMENT_ENABLED = prevEnabled;
      }
    }

    const decimalSpeed = getMovementConfig({
      MOVEMENT_ENABLED: "false",
      RIDER_SPEED_METERS_PER_SEC: "12.5",
      MOVEMENT_TICK_MS: "500",
    });
    assert.deepEqual(decimalSpeed, {
      enabled: false,
      speedMetersPerSec: 12.5,
      tickMs: 500,
    });

    assert.throws(() => getMovementConfig({ MOVEMENT_ENABLED: "yes" }));
    assert.throws(() =>
      getMovementConfig({ RIDER_SPEED_METERS_PER_SEC: "0" })
    );
    assert.throws(() =>
      getMovementConfig({ RIDER_SPEED_METERS_PER_SEC: "-10" })
    );
    assert.throws(() =>
      getMovementConfig({ RIDER_SPEED_METERS_PER_SEC: "fast" })
    );
    assert.throws(() => getMovementConfig({ MOVEMENT_TICK_MS: "0" }));
    assert.throws(() => getMovementConfig({ MOVEMENT_TICK_MS: "1.5" }));
  });

  it("prevents overlapping ticks, catches errors safely, and waits for active runs on stop", async () => {
    const disabledWorker = startRiderMovementWorker({
      enabled: false,
      moveTask: async () => {
        throw new Error("Should not execute when disabled");
      },
      dispatchTask: async () => {
        throw new Error("Should not execute when disabled");
      },
    });
    assert.equal(disabledWorker.enabled, false);
    await disabledWorker.stop();

    let started = 0;
    let release;
    const worker = startRiderMovementWorker({
      enabled: true,
      speedMetersPerSec: 75.5,
      tickMs: 15,
      moveTask: async ({ stepMeters }) => {
        assert.ok(Math.abs(stepMeters - 75.5 * 0.015) < 1e-9);
        started += 1;
        if (started === 1) {
          await new Promise((resolve) => {
            release = resolve;
          });
          throw new Error("Simulated transient movement error");
        }
        return {
          movedRiders: 0,
          pickedUpCount: 0,
          deliveredCount: 0,
          failedRiderIds: [],
        };
      },
      dispatchTask: async () => ({ assignedCount: 0, assignedOrderIds: [] }),
    });

    const first = worker.runOnce();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(started, 1);

    let stopped = false;
    const stopPromise = worker.stop().then(() => {
      stopped = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(stopped, false);

    release();
    await first;
    await stopPromise;
    assert.equal(stopped, true);
  });
});
