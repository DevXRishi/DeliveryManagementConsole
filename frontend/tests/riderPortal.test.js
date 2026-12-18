import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCurrentSessionUser } from "../src/api/authApi.js";
import { updateRiderAvailability } from "../src/api/ridersApi.js";
import { evaluateRouteAccess } from "../src/components/auth/routeAccess.js";
import { createPollingController } from "../src/hooks/pollingController.js";
import {
  categorizeRiderOrders,
  getDeliveryProgressState,
  getRiderAssignmentEligibility,
  performAvailabilityUpdate,
} from "../src/utils/riderHelpers.js";

describe("Rider Portal helpers and contracts", () => {
  it("categorizes active, completed, and cancelled orders with FIFO active sorting", () => {
    const orders = [
      { id: 10, status: "delivered", deliveredAt: "2026-12-18T08:00:00Z" },
      { id: 12, status: "delivered", deliveredAt: "2026-12-18T09:15:00Z" },
      { id: 15, status: "rider_assigned", assignedAt: "2026-12-18T09:10:00Z" },
      { id: 14, status: "picked_up", assignedAt: "2026-12-18T09:05:00Z" },
      { id: 11, status: "cancelled", cancelledAt: "2026-12-18T08:30:00Z" },
      { id: 16, status: "placed", createdAt: "2026-12-18T09:12:00Z" },
    ];

    const grouped = categorizeRiderOrders(orders);

    assert.equal(grouped.activeOrders.length, 2);
    assert.equal(grouped.activeOrders[0].order.id, 14);
    assert.equal(grouped.activeOrders[0].inferredQueuePosition, 1);
    assert.equal(grouped.activeOrders[0].isCurrentDelivery, true);

    assert.equal(grouped.activeOrders[1].order.id, 15);
    assert.equal(grouped.activeOrders[1].inferredQueuePosition, 2);
    assert.equal(grouped.activeOrders[1].isCurrentDelivery, false);

    assert.deepEqual(
      grouped.completedOrders.map((o) => o.id),
      [12, 10]
    );
    assert.deepEqual(
      grouped.cancelledOrders.map((o) => o.id),
      [11]
    );
  });

  it("breaks FIFO active-order timestamp ties by ascending order ID", () => {
    const grouped = categorizeRiderOrders([
      { id: 25, status: "rider_assigned", assignedAt: "2026-12-18T09:00:00Z" },
      { id: 21, status: "rider_assigned", assignedAt: "2026-12-18T09:00:00Z" },
    ]);

    assert.deepEqual(
      grouped.activeOrders.map((entry) => entry.order.id),
      [21, 25]
    );
    assert.equal(grouped.activeOrders[0].isCurrentDelivery, true);
    assert.equal(grouped.activeOrders[1].isCurrentDelivery, false);
  });

  it("maps lifecycle progress steps accurately and handles cancelled orders separately", () => {
    const placed = getDeliveryProgressState("placed");
    assert.equal(placed.isCancelled, false);
    assert.deepEqual(
      placed.steps.map((s) => s.state),
      ["current", "upcoming", "upcoming", "upcoming", "upcoming"]
    );

    const accepted = getDeliveryProgressState("accepted");
    assert.deepEqual(
      accepted.steps.map((s) => s.state),
      ["completed", "current", "upcoming", "upcoming", "upcoming"]
    );

    const assigned = getDeliveryProgressState("rider_assigned");
    assert.equal(assigned.isCancelled, false);
    assert.deepEqual(
      assigned.steps.map((s) => s.state),
      ["completed", "completed", "current", "upcoming", "upcoming"]
    );

    const pickedUp = getDeliveryProgressState("picked_up");
    assert.deepEqual(
      pickedUp.steps.map((s) => s.state),
      ["completed", "completed", "completed", "current", "upcoming"]
    );

    const delivered = getDeliveryProgressState("delivered");
    assert.equal(
      delivered.steps.every((s) => s.state === "completed"),
      true
    );

    const cancelled = getDeliveryProgressState("cancelled");
    assert.equal(cancelled.isCancelled, true);
    assert.equal(cancelled.headline, "Order cancelled");
  });

  it("derives assignment eligibility accurately from online status and 2-order cap", () => {
    const offlineIdle = getRiderAssignmentEligibility({
      isOnline: false,
      activeCount: 0,
    });
    assert.equal(offlineIdle.isEligible, false);
    assert.equal(offlineIdle.openSlots, 2);

    const offlineBusy = getRiderAssignmentEligibility({
      isOnline: false,
      activeCount: 1,
    });
    assert.equal(offlineBusy.isEligible, false);
    assert.match(offlineBusy.description, /offline/i);

    const onlineOneOrder = getRiderAssignmentEligibility({
      isOnline: true,
      activeCount: 1,
    });
    assert.equal(onlineOneOrder.isEligible, true);
    assert.equal(onlineOneOrder.openSlots, 1);

    const onlineFull = getRiderAssignmentEligibility({
      isOnline: true,
      activeCount: 2,
    });
    assert.equal(onlineFull.isEligible, false);
    assert.equal(onlineFull.openSlots, 0);
  });

  it("updates rider availability cleanly via API and surfaces errors without false success", async () => {
    const calls = [];
    const fakeRequest = async (path, options) => {
      calls.push({ path, options });
      return {
        success: true,
        rider: { riderId: 3, isOnline: true, updatedAt: "2026-12-18T10:00:00Z" },
      };
    };

    const updated = await performAvailabilityUpdate({
      riderId: 3,
      nextOnline: true,
      updateAvailabilityFn: (id, flag) =>
        updateRiderAvailability(id, flag, fakeRequest),
    });

    assert.equal(updated.isOnline, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, "/api/riders/3/availability");
    assert.equal(calls[0].options.method, "PATCH");
    assert.deepEqual(calls[0].options.body, { isOnline: true });

    await assert.rejects(
      () =>
        performAvailabilityUpdate({
          riderId: 3,
          nextOnline: false,
          updateAvailabilityFn: async () => {
            throw new Error("Server unavailable");
          },
        }),
      /Server unavailable/
    );

    await assert.rejects(
      () =>
        performAvailabilityUpdate({
          riderId: null,
          nextOnline: true,
          updateAvailabilityFn: async () => ({}),
        }),
      /rider profile ID/i
    );
  });

  it("fetches authenticated rider session via GET /api/auth/me with AbortSignal", async () => {
    const controller = new AbortController();
    let captured = null;

    const user = await getCurrentSessionUser(
      { signal: controller.signal },
      async (path, options) => {
        captured = { path, options };
        return {
          user: {
            id: 2,
            role: "rider",
            riderId: 3,
            isOnline: true,
            currentLatitude: 21.1458,
            currentLongitude: 79.0882,
          },
        };
      }
    );

    assert.equal(captured.path, "/api/auth/me");
    assert.equal(captured.options.method, "GET");
    assert.equal(captured.options.signal, controller.signal);
    assert.equal(user.riderId, 3);
    assert.equal(user.isOnline, true);
  });

  it("restricts /rider access strictly to authenticated riders", () => {
    assert.deepEqual(
      evaluateRouteAccess({
        status: "unauthenticated",
        user: null,
        allowedRoles: ["rider"],
      }),
      { decision: "unauthenticated", redirectTo: "/login" }
    );

    assert.deepEqual(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 1, role: "admin" },
        allowedRoles: ["rider"],
      }),
      { decision: "forbidden", redirectTo: "/admin" }
    );

    assert.deepEqual(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 2, role: "rider", riderId: 3 },
        allowedRoles: ["rider"],
      }),
      { decision: "allow", redirectTo: null }
    );
  });

  it("manages rider polling loading, error stale fallback, and unmount cleanup safely", async () => {
    let shouldFail = false;
    let scheduledFn = null;
    let clearedCount = 0;

    const snapshots = [];
    const controller = createPollingController({
      intervalMs: 1000,
      setTimer: (fn) => {
        scheduledFn = fn;
        return 101;
      },
      clearTimer: () => {
        clearedCount += 1;
        scheduledFn = null;
      },
      fetcher: async (signal) => {
        assert.equal(signal.aborted, false);
        if (shouldFail) {
          throw new Error("Gateway timeout");
        }
        return { me: { riderId: 3, isOnline: true }, orders: [{ id: 50 }] };
      },
      onStateChange: (state) => snapshots.push(state),
    });

    assert.equal(controller.getState().isLoading, true);
    controller.start();
    await new Promise((resolve) => setTimeout(resolve, 0));

    let state = controller.getState();
    assert.equal(state.isLoading, false);
    assert.equal(state.liveMode, "live");
    assert.equal(state.data.orders.length, 1);

    shouldFail = true;
    await scheduledFn();

    state = controller.getState();
    assert.equal(state.liveMode, "stale");
    assert.equal(state.error, "Gateway timeout");
    assert.equal(state.data.orders.length, 1);

    controller.dispose();
    assert.equal(clearedCount >= 1, true);
    assert.equal(snapshots.length >= 3, true);
  });
});
