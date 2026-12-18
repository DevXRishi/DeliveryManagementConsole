import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createStore, getStoreById, listStores } from "../src/api/storesApi.js";
import {
  getRiderById,
  listRiders,
  updateRiderAvailability,
} from "../src/api/ridersApi.js";
import {
  acceptOrder,
  cancelOrder,
  createOrder,
  getOrderById,
  listOrders,
} from "../src/api/ordersApi.js";
import { createPollingController } from "../src/hooks/pollingController.js";

describe("Stores, Riders, and Orders API modules", () => {
  it("calls expected Store endpoints and payloads", async () => {
    const calls = [];
    const mockRequest = async (path, options) => {
      calls.push({ path, options });
      if (path === "/api/stores" && options.method === "GET") {
        return { success: true, stores: [{ id: 1, name: "Store A" }] };
      }
      if (path === "/api/stores/1" && options.method === "GET") {
        return { success: true, store: { id: 1, name: "Store A" } };
      }
      if (path === "/api/stores" && options.method === "POST") {
        return { success: true, store: { id: 2, name: "Store B" } };
      }
      throw new Error(`Unexpected call: ${path}`);
    };

    const stores = await listStores({}, mockRequest);
    assert.equal(stores.length, 1);

    const store = await getStoreById(1, {}, mockRequest);
    assert.equal(store.name, "Store A");

    const created = await createStore(
      {
        name: "Store B",
        address: "Nagpur",
        latitude: 21.14,
        longitude: 79.08,
      },
      mockRequest
    );
    assert.equal(created.id, 2);
    assert.deepEqual(calls[2].options.body, {
      name: "Store B",
      address: "Nagpur",
      latitude: 21.14,
      longitude: 79.08,
    });
  });

  it("calls expected Rider endpoints and boolean availability payload", async () => {
    const calls = [];
    const mockRequest = async (path, options) => {
      calls.push({ path, options });
      if (path === "/api/riders" && options.method === "GET") {
        return {
          success: true,
          riders: [{ riderId: 3, isOnline: true, activeOrderCount: 1 }],
        };
      }
      if (path === "/api/riders/3" && options.method === "GET") {
        return { success: true, rider: { riderId: 3, activeOrderCount: 1 } };
      }
      if (path === "/api/riders/3/availability" && options.method === "PATCH") {
        return { success: true, rider: { riderId: 3, isOnline: false } };
      }
      throw new Error(`Unexpected call: ${path}`);
    };

    const riders = await listRiders({}, mockRequest);
    assert.equal(riders[0].activeOrderCount, 1);

    const detail = await getRiderById(3, {}, mockRequest);
    assert.equal(detail.riderId, 3);

    const updated = await updateRiderAvailability(3, false, mockRequest);
    assert.equal(updated.isOnline, false);
    assert.deepEqual(calls[2].options.body, { isOnline: false });
  });

  it("calls expected Order endpoints, status filters, accept, and cancel payloads", async () => {
    const calls = [];
    const mockRequest = async (path, options) => {
      calls.push({ path, options });
      if (path === "/api/orders" && options.method === "GET") {
        return { success: true, orders: [{ id: 10, status: "placed" }] };
      }
      if (path === "/api/orders?status=placed" && options.method === "GET") {
        return { success: true, orders: [{ id: 10, status: "placed" }] };
      }
      if (path === "/api/orders/10" && options.method === "GET") {
        return {
          success: true,
          order: { id: 10, status: "placed", statusHistory: [] },
        };
      }
      if (path === "/api/orders" && options.method === "POST") {
        return { success: true, order: { id: 11, status: "placed" } };
      }
      if (path === "/api/orders/10/accept" && options.method === "PATCH") {
        return {
          success: true,
          queuedForRider: true,
          order: { id: 10, status: "accepted", riderId: null },
        };
      }
      if (path === "/api/orders/10/cancel" && options.method === "PATCH") {
        return {
          success: true,
          order: { id: 10, status: "cancelled", cancelReason: "Out of stock" },
        };
      }
      throw new Error(`Unexpected call: ${path}`);
    };

    assert.equal((await listOrders({ status: "all" }, mockRequest)).length, 1);
    assert.equal((await listOrders({ status: "placed" }, mockRequest)).length, 1);
    await assert.rejects(
      () => listOrders({ status: "invalid_status" }, mockRequest),
      /Unsupported order status filter/
    );

    const detail = await getOrderById(10, {}, mockRequest);
    assert.deepEqual(detail.statusHistory, []);

    const created = await createOrder(
      {
        storeId: 1,
        customerName: "Rohan",
        customerLatitude: 21.14,
        customerLongitude: 79.08,
        amount: 250,
      },
      mockRequest
    );
    assert.equal(created.id, 11);

    const accepted = await acceptOrder(10, mockRequest);
    assert.equal(accepted.queuedForRider, true);
    assert.equal(accepted.order.status, "accepted");

    const cancelled = await cancelOrder(10, "Out of stock", mockRequest);
    assert.equal(cancelled.status, "cancelled");
    assert.deepEqual(calls[calls.length - 1].options.body, {
      cancelReason: "Out of stock",
    });
  });
});

describe("Controlled polling mechanism", () => {
  it("prevents overlapping polls, marks failed polls stale, and cleans up on hidden/dispose", async () => {
    let fetchCount = 0;
    let abortedCount = 0;
    let releaseFirst;
    let shouldFail = false;

    const scheduledTimers = new Map();
    let nextTimerId = 1;

    const controller = createPollingController({
      intervalMs: 2500,
      setTimer: (fn, ms) => {
        const id = nextTimerId++;
        scheduledTimers.set(id, { fn, ms });
        return id;
      },
      clearTimer: (id) => {
        scheduledTimers.delete(id);
      },
      now: () => "2026-12-18T07:00:00.000Z",
      fetcher: (signal) => {
        fetchCount += 1;
        signal.addEventListener("abort", () => {
          abortedCount += 1;
        });

        if (fetchCount === 1) {
          return new Promise((resolve) => {
            releaseFirst = () => resolve({ count: 1 });
          });
        }

        if (shouldFail) {
          return Promise.reject(new Error("Server unavailable"));
        }

        return Promise.resolve({ count: fetchCount });
      },
    });

    controller.start();
    assert.equal(fetchCount, 1);
    assert.equal(controller.getState().isFetching, true);
    assert.equal(scheduledTimers.size, 0);

    // Concurrent background start must not overlap
    controller.start();
    assert.equal(fetchCount, 1);

    releaseFirst();
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(controller.getState().liveMode, "live");
    assert.deepEqual(controller.getState().data, { count: 1 });
    assert.equal(scheduledTimers.size, 1);

    // Simulate scheduled poll failing -> liveMode becomes "stale", cached data preserved
    shouldFail = true;
    const firstTimer = [...scheduledTimers.values()][0];
    scheduledTimers.clear();
    await firstTimer.fn();

    assert.equal(controller.getState().liveMode, "stale");
    assert.equal(controller.getState().error, "Server unavailable");
    assert.deepEqual(controller.getState().data, { count: 1 });

    // Hiding tab clears timer and pauses polling
    controller.setHidden(true);
    assert.equal(scheduledTimers.size, 0);
    assert.equal(controller.getState().liveMode, "paused");

    // Returning visible triggers immediate recovery poll
    shouldFail = false;
    controller.setHidden(false);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(controller.getState().liveMode, "live");
    assert.equal(controller.getState().error, null);
    assert.equal(scheduledTimers.size, 1);

    // Manual pause + resume + dispose aborts in-flight work cleanly
    controller.pause();
    assert.equal(controller.getState().liveMode, "paused");
    assert.equal(scheduledTimers.size, 0);

    controller.dispose();
    assert.equal(scheduledTimers.size, 0);
    assert.equal(abortedCount, 0);
  });

  it("aborts an in-flight request when hidden or disposed mid-flight", async () => {
    let aborted = false;

    const controller = createPollingController({
      intervalMs: 2500,
      setTimer: () => 1,
      clearTimer: () => {},
      fetcher: (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    });

    controller.start();
    assert.equal(aborted, false);
    controller.dispose();
    assert.equal(aborted, true);
  });
});
