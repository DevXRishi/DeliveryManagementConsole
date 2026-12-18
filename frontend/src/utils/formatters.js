const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function isBlankInput(value) {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  );
}

export function formatCurrency(amount) {
  if (isBlankInput(amount)) {
    return "—";
  }
  const num = Number(amount);
  if (!Number.isFinite(num)) {
    return "—";
  }
  return inrFormatter.format(num);
}

export function formatCoordinates(latitude, longitude) {
  if (isBlankInput(latitude) || isBlankInput(longitude)) {
    return "—";
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return "—";
  }
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

export function formatTime(isoString) {
  if (!isoString) {
    return "—";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatDateTime(isoString) {
  if (!isoString) {
    return "—";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDurationSeconds(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = String(Math.floor(safe / 60)).padStart(2, "0");
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function getAutoCancelRemainingSeconds(
  createdAt,
  nowMs = Date.now(),
  timeoutSeconds = 120
) {
  if (!createdAt) {
    return null;
  }
  const createdMs = new Date(createdAt).getTime();
  if (Number.isNaN(createdMs)) {
    return null;
  }
  const elapsedSeconds = Math.floor((nowMs - createdMs) / 1000);
  return Math.max(0, timeoutSeconds - elapsedSeconds);
}
