import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getReportSummary } from "../src/api/reportsApi.js";
import { evaluateRouteAccess } from "../src/components/auth/routeAccess.js";
import {
  buildDailyTrendChartModel,
  buildRiderComparisonRows,
  buildStatusBreakdownList,
  formatAverageDeliveryMinutes,
  formatCancellationSummary,
  getPresetDateRange,
  getReportsPageViewState,
  validateReportDateRange,
} from "../src/utils/reportHelpers.js";

describe("Reports API and analytics helpers", () => {
  it("calls GET /api/reports/summary with optional date range query params", async () => {
    const calls = [];
    const fakeRequest = async (path, options) => {
      calls.push({ path, options });
      return {
        success: true,
        summary: {
          totals: { totalOrders: 12, deliveredOrders: 8, cancelledOrders: 1 },
        },
      };
    };

    const filtered = await getReportSummary(
      { from: "2026-12-01", to: "2026-12-10" },
      fakeRequest
    );
    assert.equal(filtered.totals.totalOrders, 12);
    assert.equal(
      calls[0].path,
      "/api/reports/summary?from=2026-12-01&to=2026-12-10"
    );

    await getReportSummary({}, fakeRequest);
    assert.equal(calls[1].path, "/api/reports/summary");

    await assert.rejects(
      () => getReportSummary({}, async () => ({ success: true })),
      /Invalid reports summary response/i
    );
  });

  it("validates date range filters and rejects reversed or malformed ranges", () => {
    assert.deepEqual(
      validateReportDateRange({ from: "2026-12-01", to: "2026-12-10" }),
      {
        valid: true,
        error: "",
        from: "2026-12-01",
        to: "2026-12-10",
      }
    );

    const reversed = validateReportDateRange({
      from: "2026-12-15",
      to: "2026-12-10",
    });
    assert.equal(reversed.valid, false);
    assert.match(reversed.error, /after To date/i);

    const malformed = validateReportDateRange({
      from: "12/15/2026",
      to: "",
    });
    assert.equal(malformed.valid, false);
    assert.match(malformed.error, /YYYY-MM-DD/);
  });

  it("computes UTC preset ranges accurately for all, today, 7d, and 30d", () => {
    const fixedNow = new Date("2026-12-18T14:00:00.000Z");

    assert.deepEqual(getPresetDateRange("all", fixedNow), {
      from: "",
      to: "",
    });
    assert.deepEqual(getPresetDateRange("today", fixedNow), {
      from: "2026-12-18",
      to: "2026-12-18",
    });
    assert.deepEqual(getPresetDateRange("7d", fixedNow), {
      from: "2026-12-12",
      to: "2026-12-18",
    });
    assert.deepEqual(getPresetDateRange("30d", fixedNow), {
      from: "2026-11-19",
      to: "2026-12-18",
    });
  });

  it("formats average delivery time and cancellation rate safely including empty datasets", () => {
    assert.equal(
      formatAverageDeliveryMinutes({ averageMinutes: 9.25, sampleSize: 4 }),
      "9.3 min"
    );
    assert.equal(
      formatAverageDeliveryMinutes({ averageMinutes: null, sampleSize: 0 }),
      "—"
    );

    assert.deepEqual(
      formatCancellationSummary({
        ratePercent: 14.29,
        cancelledCount: 1,
        totalOrders: 7,
      }),
      {
        percentLabel: "14.3%",
        ratioLabel: "1 of 7 orders",
      }
    );

    assert.deepEqual(
      formatCancellationSummary({
        ratePercent: 0,
        cancelledCount: 0,
        totalOrders: 0,
      }),
      {
        percentLabel: "0.0%",
        ratioLabel: "0 of 0 orders",
      }
    );
  });

  it("builds status breakdown, daily trend chart model, and rider comparison bars", () => {
    const breakdown = buildStatusBreakdownList(
      {
        placed: 1,
        accepted: 0,
        rider_assigned: 2,
        picked_up: 1,
        delivered: 5,
        cancelled: 1,
      },
      10
    );
    assert.equal(breakdown.length, 6);
    assert.equal(breakdown[4].status, "delivered");
    assert.equal(breakdown[4].percentage, 50);

    const chart = buildDailyTrendChartModel([
      { date: "2026-12-17", totalOrders: 10, deliveredOrders: 6, cancelledOrders: 2 },
      { date: "2026-12-18", totalOrders: 5, deliveredOrders: 5, cancelledOrders: 0 },
    ]);
    assert.equal(chart.maxTotal, 10);
    assert.equal(chart.bars[0].totalHeightPct, 100);
    assert.equal(chart.bars[1].totalHeightPct, 50);
    assert.equal(chart.bars[0].deliveredPctOfBar, 60);
    assert.equal(chart.bars[0].cancelledPctOfBar, 20);

    const riders = buildRiderComparisonRows([
      { riderId: 1, name: "Rider One", deliveredOrders: 8, activeOrders: 2, totalAssignedOrders: 10 },
      { riderId: 2, name: "Rider Two", deliveredOrders: 5, activeOrders: 0, totalAssignedOrders: 5 },
    ]);
    assert.equal(riders[0].barWidthPct, 100);
    assert.equal(riders[1].barWidthPct, 50);
  });

  it("derives loading, error, empty, and ready page states and restricts /admin/reports to admin role", () => {
    assert.equal(
      getReportsPageViewState({ isLoading: true, error: "", summary: null }),
      "loading"
    );
    assert.equal(
      getReportsPageViewState({
        isLoading: false,
        error: "Server error",
        summary: null,
      }),
      "error"
    );
    assert.equal(
      getReportsPageViewState({
        isLoading: false,
        error: "",
        summary: { totals: { totalOrders: 0 } },
      }),
      "empty"
    );
    assert.equal(
      getReportsPageViewState({
        isLoading: false,
        error: "",
        summary: { totals: { totalOrders: 5 } },
      }),
      "ready"
    );

    assert.equal(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 2, role: "rider", riderId: 3 },
        allowedRoles: ["admin"],
      }).decision,
      "forbidden"
    );
    assert.equal(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 1, role: "admin" },
        allowedRoles: ["admin"],
      }).decision,
      "allow"
    );
  });
});
