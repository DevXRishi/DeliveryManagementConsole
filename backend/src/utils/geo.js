const EARTH_RADIUS_METERS = 6371000;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  for (const value of [lat1, lng1, lat2, lng2]) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new TypeError("Coordinates must be finite numbers");
    }
  }

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

function validateCoordinate(value, min, max, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number`);
  }
  if (value < min || value > max) {
    throw new RangeError(`${label} must be between ${min} and ${max}`);
  }
}

export function stepTowardsCoordinate(
  currentLat,
  currentLng,
  targetLat,
  targetLng,
  maxStepMeters
) {
  validateCoordinate(currentLat, -90, 90, "currentLat");
  validateCoordinate(currentLng, -180, 180, "currentLng");
  validateCoordinate(targetLat, -90, 90, "targetLat");
  validateCoordinate(targetLng, -180, 180, "targetLng");

  if (typeof maxStepMeters !== "number" || !Number.isFinite(maxStepMeters)) {
    throw new TypeError("maxStepMeters must be a finite number");
  }
  if (maxStepMeters <= 0) {
    throw new RangeError("maxStepMeters must be greater than 0");
  }

  const distanceMeters = haversineDistanceMeters(
    currentLat,
    currentLng,
    targetLat,
    targetLng
  );

  if (distanceMeters <= maxStepMeters) {
    return {
      latitude: targetLat,
      longitude: targetLng,
      arrived: true,
    };
  }

  const ratio = maxStepMeters / distanceMeters;

  return {
    latitude: currentLat + (targetLat - currentLat) * ratio,
    longitude: currentLng + (targetLng - currentLng) * ratio,
    arrived: false,
  };
}
