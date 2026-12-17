import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  haversineDistanceMeters,
  stepTowardsCoordinate,
} from "../src/utils/geo.js";

describe("Geographic movement helper", () => {
  it("moves proportionally toward destination by maxStepMeters without arriving prematurely", () => {
    const startLat = 21.1398;
    const startLng = 79.0806;
    const targetLat = 21.1604;
    const targetLng = 79.0823;
    const stepMeters = 150;

    const initialDistance = haversineDistanceMeters(
      startLat,
      startLng,
      targetLat,
      targetLng
    );
    assert.ok(initialDistance > 2000);

    const next = stepTowardsCoordinate(
      startLat,
      startLng,
      targetLat,
      targetLng,
      stepMeters
    );

    assert.equal(next.arrived, false);
    assert.ok(next.latitude > startLat && next.latitude < targetLat);
    assert.ok(next.longitude > startLng && next.longitude < targetLng);

    const movedDistance = haversineDistanceMeters(
      startLat,
      startLng,
      next.latitude,
      next.longitude
    );
    assert.ok(Math.abs(movedDistance - stepMeters) < 0.5);

    const remainingDistance = haversineDistanceMeters(
      next.latitude,
      next.longitude,
      targetLat,
      targetLng
    );
    assert.ok(Math.abs(initialDistance - remainingDistance - stepMeters) < 0.5);
  });

  it("snaps cleanly to destination when within maxStepMeters or at exact step boundary", () => {
    const startLat = 21.1458;
    const startLng = 79.0882;
    const targetLat = 21.1465;
    const targetLng = 79.0889;

    const distance = haversineDistanceMeters(
      startLat,
      startLng,
      targetLat,
      targetLng
    );

    const withinStep = stepTowardsCoordinate(
      startLat,
      startLng,
      targetLat,
      targetLng,
      distance + 25
    );
    assert.deepEqual(withinStep, {
      latitude: targetLat,
      longitude: targetLng,
      arrived: true,
    });

    const exactBoundary = stepTowardsCoordinate(
      startLat,
      startLng,
      targetLat,
      targetLng,
      distance
    );
    assert.deepEqual(exactBoundary, {
      latitude: targetLat,
      longitude: targetLng,
      arrived: true,
    });
  });

  it("handles zero-distance / already-at-destination coordinates", () => {
    const lat = 21.1465;
    const lng = 79.0865;

    const result = stepTowardsCoordinate(lat, lng, lat, lng, 150);
    assert.deepEqual(result, {
      latitude: lat,
      longitude: lng,
      arrived: true,
    });
  });

  it("converges monotonically across multiple ticks until arrival", () => {
    let currentLat = 21.1156;
    let currentLng = 79.0585;
    const targetLat = 21.121;
    const targetLng = 79.064;

    let steps = 0;
    let arrived = false;
    let prevDistance = haversineDistanceMeters(
      currentLat,
      currentLng,
      targetLat,
      targetLng
    );

    while (!arrived && steps < 50) {
      const next = stepTowardsCoordinate(
        currentLat,
        currentLng,
        targetLat,
        targetLng,
        150
      );
      const nextDistance = haversineDistanceMeters(
        next.latitude,
        next.longitude,
        targetLat,
        targetLng
      );
      assert.ok(nextDistance <= prevDistance);

      currentLat = next.latitude;
      currentLng = next.longitude;
      arrived = next.arrived;
      prevDistance = nextDistance;
      steps += 1;
    }

    assert.equal(arrived, true);
    assert.equal(currentLat, targetLat);
    assert.equal(currentLng, targetLng);
    assert.ok(steps > 1);
  });

  it("rejects non-finite, out-of-range coordinates, and non-positive step distances", () => {
    assert.throws(
      () => stepTowardsCoordinate(NaN, 79, 21.1, 79.1, 150),
      TypeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, Infinity, 21.1, 79.1, 150),
      TypeError
    );
    assert.throws(
      () => stepTowardsCoordinate("21.1", 79, 21.1, 79.1, 150),
      TypeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, 79, 21.1, 79.1, null),
      TypeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, 79, 21.1, 79.1, NaN),
      TypeError
    );

    assert.throws(
      () => stepTowardsCoordinate(-90.1, 79, 21.1, 79.1, 150),
      RangeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, 180.1, 21.1, 79.1, 150),
      RangeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, 79, 91, 79.1, 150),
      RangeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, 79, 21.1, -181, 150),
      RangeError
    );

    assert.throws(
      () => stepTowardsCoordinate(21.1, 79, 21.2, 79.1, 0),
      RangeError
    );
    assert.throws(
      () => stepTowardsCoordinate(21.1, 79, 21.2, 79.1, -100),
      RangeError
    );
  });
});
