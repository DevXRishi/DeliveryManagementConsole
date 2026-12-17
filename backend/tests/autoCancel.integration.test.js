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
const { DEFAULT_AUTO_CANCEL_REASON, cancelExpiredPlacedOrders } =
  await import("../src/services/orderService.js");
const { getAutoCancelConfig, startAutoCancelWorker } = await import(
  "../src/workers/autoCancelWorker.js"
);

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let storeId;
let riderId;

async function createDatedOrder({
  status = "placed",
  assignedRiderId = null,
  ageSeconds = 0,
  cancelReason = null,
  cancelledAt = null,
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
       cancel_reason,
       created_at,
       cancelled_at
     )
     VALUES (
       $1,
       $2,
       $3,
       21.148,
       79.085,
       299.00,
       $4,
       $5,
       NOW() - make_interval(secs => $6::int),
       $7
     )
     RETURNING id`,
    [
      storeId,
      assignedRiderId,
      `AutoCancel Test ${runId}`,
      status,
      cancelReason,
      ageSeconds,
      cancelledAt,
    ]
  );

  const orderId = res.rows[0].id;
  createdOrderIds.push(orderId);

  await pool.query(
    `INSERT INTO order_status_history (
       order_id, from_status, to_status, note, changed_at
     )
     VALUES ($1, NULL, 'placed', 'Order placed', NOW() - make_interval(secs => $2::int))`,
    [orderId, ageSeconds]
  );

  if (status !== "placed") {
    await pool.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, note)
       VALUES ($1, 'placed', $2, 'Test fixture state')`,
      [orderId, status]
    );
  }

  return orderId;
}

describe("Automatic Order Cancellation Service (PostgreSQL)", () => {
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

    const hash = await bcrypt.hash("AutoCancelPass!123", 10);

    const riderUserRes = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'rider', TRUE)
       RETURNING id`,
      ["AutoCancel Rider", `autocancel-rider-${runId}@example.test`, hash]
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
      [`AutoCancel Store ${runId}`, "Sitabuldi, Nagpur"]
    );
    storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);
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

  it("cancels expired placed orders (> 120s), records system history, and spares recent and later-stage orders", async () => {
    const expiredPlacedId = await createDatedOrder({
      status: "placed",
      ageSeconds: 121,
    });
    const recentPlacedId = await createDatedOrder({
      status: "placed",
      ageSeconds: 115,
    });
    const oldAcceptedId = await createDatedOrder({
      status: "accepted",
      ageSeconds: 300,
    });
    const oldAssignedId = await createDatedOrder({
      status: "rider_assigned",
      assignedRiderId: riderId,
      ageSeconds: 300,
    });
    const oldPickedUpId = await createDatedOrder({
      status: "picked_up",
      assignedRiderId: riderId,
      ageSeconds: 300,
    });
    const oldDeliveredId = await createDatedOrder({
      status: "delivered",
      assignedRiderId: riderId,
      ageSeconds: 300,
    });
    const originalCancelTime = new Date(Date.now() - 600_000);
    const oldCancelledId = await createDatedOrder({
      status: "cancelled",
      ageSeconds: 700,
      cancelReason: "Existing manual cancel reason",
      cancelledAt: originalCancelTime,
    });

    const result = await cancelExpiredPlacedOrders({
      timeoutSeconds: 120,
      batchSize: 50,
    });

    assert.ok(result.cancelledOrderIds.includes(expiredPlacedId));
    assert.equal(result.cancelledCount, 1);

    const rowsRes = await pool.query(
      `SELECT id, status, rider_id, cancel_reason, cancelled_at
       FROM orders
       WHERE id = ANY($1::int[])`,
      [
        [
          expiredPlacedId,
          recentPlacedId,
          oldAcceptedId,
          oldAssignedId,
          oldPickedUpId,
          oldDeliveredId,
          oldCancelledId,
        ],
      ]
    );
    const byId = new Map(rowsRes.rows.map((r) => [r.id, r]));

    const cancelledRow = byId.get(expiredPlacedId);
    assert.equal(cancelledRow.status, "cancelled");
    assert.equal(cancelledRow.rider_id, null);
    assert.equal(cancelledRow.cancel_reason, DEFAULT_AUTO_CANCEL_REASON);
    assert.ok(cancelledRow.cancelled_at);

    assert.equal(byId.get(recentPlacedId).status, "placed");
    assert.equal(byId.get(oldAcceptedId).status, "accepted");
    assert.equal(byId.get(oldAssignedId).status, "rider_assigned");
    assert.equal(byId.get(oldPickedUpId).status, "picked_up");
    assert.equal(byId.get(oldDeliveredId).status, "delivered");
    assert.equal(byId.get(oldCancelledId).status, "cancelled");
    assert.equal(
      byId.get(oldCancelledId).cancel_reason,
      "Existing manual cancel reason"
    );
    assert.equal(
      byId.get(oldCancelledId).cancelled_at.getTime(),
      originalCancelTime.getTime()
    );

    const historyRes = await pool.query(
      `SELECT from_status, to_status, changed_by, note, changed_at
       FROM order_status_history
       WHERE order_id = $1
       ORDER BY changed_at ASC, id ASC`,
      [expiredPlacedId]
    );
    assert.equal(historyRes.rows.length, 2);
    assert.deepEqual(
      historyRes.rows.map((h) => `${h.from_status}->${h.to_status}`),
      ["null->placed", "placed->cancelled"]
    );
    assert.equal(historyRes.rows[1].changed_by, null);
    assert.equal(historyRes.rows[1].note, DEFAULT_AUTO_CANCEL_REASON);
    assert.equal(
      historyRes.rows[1].changed_at.getTime(),
      cancelledRow.cancelled_at.getTime()
    );

    // Repeating immediately cancels zero orders and appends no duplicate history
    const repeatResult = await cancelExpiredPlacedOrders({
      timeoutSeconds: 120,
      batchSize: 50,
    });
    assert.equal(repeatResult.cancelledCount, 0);
    assert.deepEqual(repeatResult.cancelledOrderIds, []);

    const repeatHistoryCount = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM order_status_history WHERE order_id = $1`,
      [expiredPlacedId]
    );
    assert.equal(repeatHistoryCount.rows[0].cnt, 2);
  });

  it("processes expired placed orders in FIFO batches according to batchSize", async () => {
    const oldestId = await createDatedOrder({
      status: "placed",
      ageSeconds: 300,
    });
    const secondOldestId = await createDatedOrder({
      status: "placed",
      ageSeconds: 260,
    });
    const thirdOldestId = await createDatedOrder({
      status: "placed",
      ageSeconds: 220,
    });
    const fourthOldestId = await createDatedOrder({
      status: "placed",
      ageSeconds: 180,
    });
    const fifthOldestId = await createDatedOrder({
      status: "placed",
      ageSeconds: 140,
    });

    const batch1 = await cancelExpiredPlacedOrders({
      timeoutSeconds: 120,
      batchSize: 2,
    });
    assert.equal(batch1.cancelledCount, 2);
    assert.deepEqual(batch1.cancelledOrderIds, [oldestId, secondOldestId]);

    const batch2 = await cancelExpiredPlacedOrders({
      timeoutSeconds: 120,
      batchSize: 2,
    });
    assert.equal(batch2.cancelledCount, 2);
    assert.deepEqual(batch2.cancelledOrderIds, [thirdOldestId, fourthOldestId]);

    const batch3 = await cancelExpiredPlacedOrders({
      timeoutSeconds: 120,
      batchSize: 2,
    });
    assert.equal(batch3.cancelledCount, 1);
    assert.deepEqual(batch3.cancelledOrderIds, [fifthOldestId]);

    const batch4 = await cancelExpiredPlacedOrders({
      timeoutSeconds: 120,
      batchSize: 2,
    });
    assert.equal(batch4.cancelledCount, 0);
  });

  it("skips row-locked orders and avoids duplicate processing across concurrent runs", async () => {
    const lockedOrderId = await createDatedOrder({
      status: "placed",
      ageSeconds: 240,
    });
    const unlockedOrderId = await createDatedOrder({
      status: "placed",
      ageSeconds: 200,
    });

    const lockClient = await pool.connect();
    try {
      await lockClient.query("BEGIN");
      await lockClient.query(
        `SELECT id FROM orders WHERE id = $1 FOR UPDATE`,
        [lockedOrderId]
      );

      const whileLocked = await cancelExpiredPlacedOrders({
        timeoutSeconds: 120,
        batchSize: 10,
      });
      assert.deepEqual(whileLocked.cancelledOrderIds, [unlockedOrderId]);

      await lockClient.query("COMMIT");
    } finally {
      lockClient.release();
    }

    // Now create 4 more expired orders and race two concurrent runs with batchSize=2
    const raceIds = await Promise.all([
      createDatedOrder({ status: "placed", ageSeconds: 180 }),
      createDatedOrder({ status: "placed", ageSeconds: 170 }),
      createDatedOrder({ status: "placed", ageSeconds: 160 }),
      createDatedOrder({ status: "placed", ageSeconds: 150 }),
    ]);
    const expectedIds = [lockedOrderId, ...raceIds];

    const [runA, runB] = await Promise.all([
      cancelExpiredPlacedOrders({ timeoutSeconds: 120, batchSize: 3 }),
      cancelExpiredPlacedOrders({ timeoutSeconds: 120, batchSize: 3 }),
    ]);

    const combined = [...runA.cancelledOrderIds, ...runB.cancelledOrderIds];
    assert.equal(new Set(combined).size, combined.length);
    assert.equal(combined.length, expectedIds.length);
    for (const id of expectedIds) {
      assert.ok(combined.includes(id));
    }

    const historyCounts = await pool.query(
      `SELECT order_id, COUNT(*)::int AS cnt
       FROM order_status_history
       WHERE order_id = ANY($1::int[]) AND to_status = 'cancelled'
       GROUP BY order_id`,
      [expectedIds]
    );
    assert.equal(historyCounts.rows.length, expectedIds.length);
    for (const row of historyCounts.rows) {
      assert.equal(row.cnt, 1);
    }
  });
});

describe("Auto-cancel worker config & lifecycle", () => {
  it("validates environment configuration and rejects invalid values", () => {
    const defaults = getAutoCancelConfig({});
    assert.deepEqual(defaults, {
      enabled: true,
      timeoutSeconds: 120,
      batchSize: 50,
      tickMs: 1000,
    });

    const custom = getAutoCancelConfig({
      AUTO_CANCEL_ENABLED: "false",
      AUTO_CANCEL_TIMEOUT_SECONDS: "90",
      AUTO_CANCEL_BATCH_SIZE: "25",
      AUTO_CANCEL_TICK_MS: "500",
    });
    assert.deepEqual(custom, {
      enabled: false,
      timeoutSeconds: 90,
      batchSize: 25,
      tickMs: 500,
    });

    assert.throws(() =>
      getAutoCancelConfig({ AUTO_CANCEL_ENABLED: "invalid" })
    );
    assert.throws(() =>
      getAutoCancelConfig({ AUTO_CANCEL_TIMEOUT_SECONDS: "0" })
    );
    assert.throws(() =>
      getAutoCancelConfig({ AUTO_CANCEL_BATCH_SIZE: "-5" })
    );
    assert.throws(() =>
      getAutoCancelConfig({ AUTO_CANCEL_TICK_MS: "1.5" })
    );
    assert.throws(() =>
      getAutoCancelConfig({ AUTO_CANCEL_TICK_MS: "abc" })
    );
  });

  it("prevents overlapping runs, catches errors safely, and waits for active runs on stop", async () => {
    const disabledWorker = startAutoCancelWorker({
      enabled: false,
      task: async () => {
        throw new Error("Should not run");
      },
    });
    assert.equal(disabledWorker.enabled, false);
    await disabledWorker.stop();

    let startedCount = 0;
    let releaseRun;
    const worker = startAutoCancelWorker({
      enabled: true,
      tickMs: 15,
      timeoutSeconds: 120,
      batchSize: 10,
      task: async () => {
        startedCount += 1;
        if (startedCount === 1) {
          await new Promise((resolve) => {
            releaseRun = resolve;
          });
          throw new Error("Simulated transient DB failure");
        }
        return { cancelledCount: 0, cancelledOrderIds: [] };
      },
    });

    const firstRun = worker.runOnce();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(startedCount, 1);

    let stopCompleted = false;
    const stopPromise = worker.stop().then(() => {
      stopCompleted = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(stopCompleted, false);

    releaseRun();
    await firstRun;
    await stopPromise;
    assert.equal(stopCompleted, true);
  });
});
