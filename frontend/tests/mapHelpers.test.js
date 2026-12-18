import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSelectedRiderLegs,
  computeMapViewportBounds,
  filterMapRiders,
  getRiderActiveOrders,
  hasValidCoordinates,
} from "../src/utils/mapHelpers.js";

describe("Operations Map helpers", () => {
  it("validates coordinates cleanly against null, blank strings, and out-of-range values", () => {
    assert.equal(hasValidCoordinates(21.1458, 79.0882), true);
    assert.equal(hasValidCoordinates("21.15", "79.09"), true);
    assert.equal(hasValidCoordinates(null, 79.0882), false);
    assert.equal(hasValidCoordinates("", "79.0882"), false);
    assert.equal(hasValidCoordinates(95, 79.0882), false);
    assert.equal(hasValidCoordinates(21.1458, 190), false);
  });

  it("extracts active rider orders sorted in FIFO assignedAt then id order", () => {
    const orders = [
      { id: 14, riderId: 3, status: "delivered", assignedAt: "2026-12-18T08:00:00Z" },
      { id: 18, riderId: 3, status: "rider_assigned", assignedAt: "2026-12-18T09:05:00Z" },
      { id: 16, riderId: 3, status: "picked_up", assignedAt: "2026-12-18T09:00:00Z" },
      { id: 15, riderId: 4, status: "rider_assigned", assignedAt: "2026-12-18T08:30:00Z" },
      { id: 20, riderId: 3, status: "rider_assigned", assignedAt: "2026-12-18T09:05:00Z" },
      { id: 21, riderId: null, status: "accepted", assignedAt: null },
    ];

    const active = getRiderActiveOrders(orders, 3);
    assert.deepEqual(
      active.map((order) => order.id),
      [16, 18, 20]
    );
  });

  it("builds store-bound and planned delivery legs for rider_assigned target order", () => {
    const rider = {
      riderId: 3,
      currentLatitude: 21.14,
      currentLongitude: 79.08,
    };
    const activeOrders = [
      {
        id: 101,
        status: "rider_assigned",
        storeId: 1,
        store: { id: 1, name: "Sitabuldi Hub", latitude: 21.1458, longitude: 79.0882 },
        customerName: "Aarav Sharma",
        customerLatitude: 21.16,
        customerLongitude: 79.1,
      },
      {
        id: 102,
        status: "rider_assigned",
        storeId: 2,
        store: { id: 2, name: "Dharampeth Mart", latitude: 21.139, longitude: 79.061 },
        customerName: "Priya Deshmukh",
        customerLatitude: 21.13,
        customerLongitude: 79.05,
      },
    ];

    const result = buildSelectedRiderLegs(rider, activeOrders);
    assert.equal(result.activeTargetOrder.id, 101);
    assert.equal(result.routePolylines.length, 2);
    assert.equal(result.routePolylines[0].legType, "to_store");
    assert.equal(result.routePolylines[1].legType, "planned_delivery");
    assert.equal(result.customerMarkers.length, 2);
    assert.equal(result.customerMarkers[0].isCurrentTarget, true);
    assert.equal(result.customerMarkers[1].isCurrentTarget, false);
  });

  it("builds direct delivery leg for picked_up order and omits lines if rider coordinates missing", () => {
    const pickedOrder = [
      {
        id: 105,
        status: "picked_up",
        storeId: 1,
        store: { id: 1, name: "Sitabuldi Hub", latitude: 21.1458, longitude: 79.0882 },
        customerName: "Rohan Joshi",
        customerLatitude: 21.155,
        customerLongitude: 79.095,
      },
    ];

    const withCoords = buildSelectedRiderLegs(
      { riderId: 5, currentLatitude: 21.147, currentLongitude: 79.089 },
      pickedOrder
    );
    assert.equal(withCoords.routePolylines.length, 1);
    assert.equal(withCoords.routePolylines[0].legType, "to_customer");

    const withoutCoords = buildSelectedRiderLegs(
      { riderId: 5, currentLatitude: null, currentLongitude: null },
      pickedOrder
    );
    assert.equal(withoutCoords.routePolylines.length, 0);
    assert.equal(withoutCoords.customerMarkers.length, 1);
  });

  it("filters riders cleanly and computes valid viewport bounds", () => {
    const riders = [
      { riderId: 1, isOnline: true, activeOrderCount: 2, currentLatitude: 21.14, currentLongitude: 79.08 },
      { riderId: 2, isOnline: true, activeOrderCount: 0, currentLatitude: null, currentLongitude: null },
      { riderId: 3, isOnline: false, activeOrderCount: 1, currentLatitude: 21.16, currentLongitude: 79.1 },
    ];
    const stores = [
      { id: 1, latitude: 21.15, longitude: 79.09 },
      { id: 2, latitude: null, longitude: 79.07 },
    ];

    assert.deepEqual(
      filterMapRiders(riders, "online").map((r) => r.riderId),
      [1, 2]
    );
    assert.deepEqual(
      filterMapRiders(riders, "active").map((r) => r.riderId),
      [1, 3]
    );
    assert.equal(computeMapViewportBounds(stores, riders).length, 3);
  });
});
