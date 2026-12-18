import { ORDER_STATUSES, getStatusMeta } from "./statusConfig.js";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function toUtcYmd(date) {
  return date.toISOString().slice(0, 10);
}

export function validateReportDateRange({ from = "", to = "" } = {}) {
  const normalizedFrom = typeof from === "string" ? from.trim() : "";
  const normalizedTo = typeof to === "string" ? to.trim() : "";

  if (normalizedFrom && !DATE_ONLY_REGEX.test(normalizedFrom)) {
    return {
      valid: false,
      error: "From date must use YYYY-MM-DD format.",
      from: normalizedFrom,
      to: normalizedTo,
    };
  }

  if (normalizedTo && !DATE_ONLY_REGEX.test(normalizedTo)) {
    return {
      valid: false,
      error: "To date must use YYYY-MM-DD format.",
      from: normalizedFrom,
      to: normalizedTo,
    };
  }

  if (normalizedFrom && normalizedTo && normalizedFrom > normalizedTo) {
    return {
      valid: false,
      error: "From date must not be after To date.",
      from: normalizedFrom,
      to: normalizedTo,
    };
  }

  return {
    valid: true,
    error: "",
    from: normalizedFrom,
    to: normalizedTo,
  };
}

export function getPresetDateRange(presetKey, now = new Date()) {
  if (presetKey === "all") {
    return { from: "", to: "" };
  }

  const endUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const to = toUtcYmd(endUtc);

  if (presetKey === "today") {
    return { from: to, to };
  }

  const daysBack = presetKey === "30d" ? 29 : 6;
  const startUtc = new Date(endUtc.getTime() - daysBack * 86_400_000);
  return {
    from: toUtcYmd(startUtc),
    to,
  };
}

export function formatAverageDeliveryMinutes(averageDeliveryTime) {
  const minutes = averageDeliveryTime?.averageMinutes;
  const sampleSize = Number(averageDeliveryTime?.sampleSize || 0);

  if (
    sampleSize <= 0 ||
    minutes === null ||
    minutes === undefined ||
    !Number.isFinite(Number(minutes))
  ) {
    return "—";
  }

  return `${Number(minutes).toFixed(1)} min`;
}

export function formatCancellationSummary(cancellationRate) {
  const totalOrders = Number(cancellationRate?.totalOrders || 0);
  const cancelledCount = Number(cancellationRate?.cancelledCount || 0);
  const rate =
    totalOrders > 0 && Number.isFinite(Number(cancellationRate?.ratePercent))
      ? Number(cancellationRate.ratePercent)
      : 0;

  return {
    percentLabel: `${rate.toFixed(1)}%`,
    ratioLabel: `${cancelledCount} of ${totalOrders} orders`,
  };
}

export function buildStatusBreakdownList(statusBreakdown = {}, totalOrders = 0) {
  const denominator = Math.max(0, Number(totalOrders || 0));

  return ORDER_STATUSES.map((status) => {
    const count = Math.max(0, Number(statusBreakdown?.[status] || 0));
    const percentage =
      denominator > 0 ? Math.round((count / denominator) * 1000) / 10 : 0;
    const meta = getStatusMeta(status);

    return {
      status,
      label: meta.label,
      dotColor: meta.dotColor,
      count,
      percentage,
    };
  });
}

function formatShortUtcDate(ymdString) {
  if (!DATE_ONLY_REGEX.test(String(ymdString || ""))) {
    return String(ymdString || "");
  }
  const [year, month, day] = ymdString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

export function buildDailyTrendChartModel(dailyOrderTrend = []) {
  const entries = Array.isArray(dailyOrderTrend) ? dailyOrderTrend : [];
  const maxTotal = entries.reduce(
    (max, item) => Math.max(max, Number(item.totalOrders || 0)),
    0
  );

  const safeMax = Math.max(1, maxTotal);
  const bars = entries.map((entry) => {
    const total = Math.max(0, Number(entry.totalOrders || 0));
    const delivered = Math.max(0, Number(entry.deliveredOrders || 0));
    const cancelled = Math.max(0, Number(entry.cancelledOrders || 0));
    const inProgress = Math.max(0, total - delivered - cancelled);

    return {
      date: entry.date,
      shortDate: formatShortUtcDate(entry.date),
      totalOrders: total,
      deliveredOrders: delivered,
      cancelledOrders: cancelled,
      inProgressOrders: inProgress,
      totalHeightPct: Math.round((total / safeMax) * 1000) / 10,
      deliveredPctOfBar: total > 0 ? (delivered / total) * 100 : 0,
      cancelledPctOfBar: total > 0 ? (cancelled / total) * 100 : 0,
    };
  });

  return {
    maxTotal,
    bars,
  };
}

export function buildRiderComparisonRows(ordersPerRider = []) {
  const list = Array.isArray(ordersPerRider) ? ordersPerRider : [];
  const maxAssigned = list.reduce(
    (max, rider) => Math.max(max, Number(rider.totalAssignedOrders || 0)),
    0
  );

  return list.map((rider) => {
    const totalAssigned = Math.max(0, Number(rider.totalAssignedOrders || 0));
    const delivered = Math.max(0, Number(rider.deliveredOrders || 0));
    const active = Math.max(0, Number(rider.activeOrders || 0));
    const barWidthPct =
      maxAssigned > 0 ? Math.round((totalAssigned / maxAssigned) * 100) : 0;

    return {
      ...rider,
      deliveredOrders: delivered,
      activeOrders: active,
      totalAssignedOrders: totalAssigned,
      barWidthPct,
    };
  });
}

export function getReportsPageViewState({
  isLoading = false,
  error = "",
  summary = null,
}) {
  if (isLoading && !summary) {
    return "loading";
  }
  if (error && !summary) {
    return "error";
  }
  if (!summary || Number(summary.totals?.totalOrders || 0) === 0) {
    return "empty";
  }
  return "ready";
}
