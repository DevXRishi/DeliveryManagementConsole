import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeOrderKpis,
  filterOrders,
  getEstimatedAutoCancelState,
  validateCancelReason,
  validateCreateOrderInput,
  validateCreateStoreInput,
} from "../src/utils/orderHelpers.js";

describe("Admin order KPIs and filtering", () => {
  it("computes accurate status counts and online rider capacity slots", () => {
    const orders = [
      { id: 1, status: "placed" },
      { id: 2, status: "accepted" },
      { id: 3, status: "rider_assigned" },
      { id: 4, status: "picked_up" },
      { id: 5, status: "delivered" },
      { id: 6, status: "cancelled" },
    ];
    const riders = [
      { riderId: 1, isOnline: true, isActive: true, activeOrderCount: 2 },
      { riderId: 2, isOnline: true, isActive: true, activeOrderCount: 1 },
      { riderId: 3, isOnline: false, isActive: true, activeOrderCount: 0 },
    ];

    const kpis = computeOrderKpis(orders, riders);
    assert.equal(kpis.totalOrders, 6);
    assert.equal(kpis.needsAttentionCount, 1);
    assert.equal(kpis.queuedCount, 1);
    assert.equal(kpis.inTransitCount, 2);
    assert.equal(kpis.deliveredCount, 1);
    assert.equal(kpis.cancelledCount, 1);
    assert.equal(kpis.onlineRidersCount, 2);
    assert.equal(kpis.totalCapacitySlots, 4);
    assert.equal(kpis.usedActiveSlots, 3);
    assert.equal(kpis.availableSlots, 1);
  });

  it("filters by search query and status while reconciling per-status counts", () => {
    const orders = [
      {
        id: 101,
        status: "placed",
        customerName: "Rohan Deshpande",
        store: { name: "Dharampeth Fresh Mart" },
        rider: null,
      },
      {
        id: 102,
        status: "rider_assigned",
        customerName: "Ananya Joshi",
        store: { name: "Dharampeth Fresh Mart" },
        rider: { name: "Aarav Deshmukh" },
      },
      {
        id: 103,
        status: "delivered",
        customerName: "Vikram Kulkarni",
        store: { name: "Sadar Grocery Hub" },
        rider: { name: "Sneha Kulkarni" },
      },
    ];

    const result = filterOrders(orders, {
      status: "placed",
      query: "Dharampeth",
    });

    assert.equal(result.totalBeforeFilter, 3);
    assert.equal(result.totalMatchingSearch, 2);
    assert.equal(result.countsByStatus.all, 2);
    assert.equal(result.countsByStatus.placed, 1);
    assert.equal(result.countsByStatus.rider_assigned, 1);
    assert.equal(result.orders.length, 1);
    assert.equal(result.orders[0].id, 101);
  });
});

describe("Estimated auto-cancel countdown and form validators", () => {
  it("computes remaining seconds only for placed orders and clamps expired timestamps", () => {
    const baseMs = Date.parse("2026-12-18T08:00:00.000Z");

    const placedFresh = getEstimatedAutoCancelState(
      { status: "placed", createdAt: "2026-12-18T07:59:00.000Z" },
      baseMs
    );
    assert.equal(placedFresh.isPlaced, true);
    assert.equal(placedFresh.remainingSeconds, 60);
    assert.equal(placedFresh.isExpiredEstimate, false);
    assert.equal(placedFresh.isUrgent, false);

    const placedExpired = getEstimatedAutoCancelState(
      { status: "placed", createdAt: "2026-12-18T07:57:00.000Z" },
      baseMs
    );
    assert.equal(placedExpired.remainingSeconds, 0);
    assert.equal(placedExpired.isExpiredEstimate, true);
    assert.equal(placedExpired.isUrgent, true);

    const acceptedOrder = getEstimatedAutoCancelState(
      { status: "accepted", createdAt: "2026-12-18T07:59:00.000Z" },
      baseMs
    );
    assert.equal(acceptedOrder.isPlaced, false);
    assert.equal(acceptedOrder.remainingSeconds, null);
  });

  it("validates create order, cancel reason, and create store inputs per backend rules", () => {
    const invalidOrder = validateCreateOrderInput({
      storeId: "",
      customerName: "   ",
      customerLatitude: 95,
      customerLongitude: -200,
      amount: 0,
    });
    assert.equal(invalidOrder.isValid, false);
    assert.ok(invalidOrder.errors.storeId);
    assert.ok(invalidOrder.errors.customerName);
    assert.ok(invalidOrder.errors.customerLatitude);
    assert.ok(invalidOrder.errors.customerLongitude);
    assert.ok(invalidOrder.errors.amount);

    const validOrder = validateCreateOrderInput({
      storeId: "1",
      customerName: "  Priya Wankhede  ",
      customerLatitude: "21.1458",
      customerLongitude: "79.0882",
      amount: "425.555",
    });
    assert.equal(validOrder.isValid, true);
    assert.equal(validOrder.payload.storeId, 1);
    assert.equal(validOrder.payload.customerName, "Priya Wankhede");
    assert.equal(validOrder.payload.amount, 425.56);

    assert.equal(validateCancelReason("   ").valid, false);
    assert.equal(validateCancelReason("a".repeat(101)).valid, false);
    assert.deepEqual(validateCancelReason("  Duplicate order  "), {
      valid: true,
      error: "",
      value: "Duplicate order",
    });

    assert.equal(
      validateCreateStoreInput({
        name: "Test Store",
        address: "Nagpur",
        latitude: 21.14,
        longitude: 79.08,
      }).isValid,
      true
    );
  });
});
