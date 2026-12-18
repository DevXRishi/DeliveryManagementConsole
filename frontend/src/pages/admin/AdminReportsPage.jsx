import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowClockwise,
  CalendarBlank,
  CheckCircle,
  Clock,
  Package,
  Users,
  WarningCircle,
} from "@phosphor-icons/react";
import { getReportSummary } from "../../api/reportsApi.js";
import EmptyState from "../../components/common/EmptyState.jsx";
import ErrorBanner from "../../components/common/ErrorBanner.jsx";
import KpiCard from "../../components/common/KpiCard.jsx";
import LoadingSkeleton from "../../components/common/LoadingSkeleton.jsx";
import StatusBadge from "../../components/common/StatusBadge.jsx";
import AdminShell from "../../components/layout/AdminShell.jsx";
import DailyOrderTrendChart from "../../components/reports/DailyOrderTrendChart.jsx";
import {
  buildRiderComparisonRows,
  buildStatusBreakdownList,
  formatAverageDeliveryMinutes,
  formatCancellationSummary,
  getPresetDateRange,
  getReportsPageViewState,
  validateReportDateRange,
} from "../../utils/reportHelpers.js";

const PRESET_OPTIONS = [
  { id: "all", label: "All Time" },
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
];

export default function AdminReportsPage() {
  const [activePreset, setActivePreset] = useState("all");
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [appliedRange, setAppliedRange] = useState({ from: "", to: "" });
  const [validationError, setValidationError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  const requestKey = `${appliedRange.from}|${appliedRange.to}|${reloadCount}`;

  const [reportState, setReportState] = useState({
    key: null,
    summary: null,
    error: "",
  });

  useEffect(() => {
    const controller = new AbortController();

    getReportSummary({
      from: appliedRange.from,
      to: appliedRange.to,
      signal: controller.signal,
    })
      .then((summary) => {
        if (!controller.signal.aborted) {
          setReportState({ key: requestKey, summary, error: "" });
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError" && !controller.signal.aborted) {
          setReportState((prev) => ({
            key: requestKey,
            summary: prev.summary,
            error: err?.message || "Failed to load reports summary",
          }));
        }
      });

    return () => controller.abort();
  }, [appliedRange.from, appliedRange.to, requestKey]);

  const isLoading = reportState.key !== requestKey;
  const error = reportState.key === requestKey ? reportState.error : "";
  const summary = reportState.summary;

  const viewState = getReportsPageViewState({
    isLoading,
    error,
    summary,
  });

  const handleRefresh = useCallback(() => {
    setReloadCount((prev) => prev + 1);
  }, []);

  function handlePresetClick(presetId) {
    const nextRange = getPresetDateRange(presetId);
    setActivePreset(presetId);
    setDraftFrom(nextRange.from);
    setDraftTo(nextRange.to);
    setValidationError("");
    setAppliedRange(nextRange);
  }

  function handleApplySubmit(event) {
    event.preventDefault();
    const check = validateReportDateRange({ from: draftFrom, to: draftTo });
    if (!check.valid) {
      setValidationError(check.error);
      return;
    }
    setValidationError("");
    setActivePreset(check.from || check.to ? "custom" : "all");
    setAppliedRange({ from: check.from, to: check.to });
  }

  function handleClearFilter() {
    setActivePreset("all");
    setDraftFrom("");
    setDraftTo("");
    setValidationError("");
    setAppliedRange({ from: "", to: "" });
  }

  const cancellation = useMemo(
    () => formatCancellationSummary(summary?.cancellationRate),
    [summary?.cancellationRate]
  );

  const statusItems = useMemo(
    () =>
      buildStatusBreakdownList(
        summary?.statusBreakdown,
        summary?.totals?.totalOrders
      ),
    [summary?.statusBreakdown, summary?.totals?.totalOrders]
  );

  const riderRows = useMemo(
    () => buildRiderComparisonRows(summary?.ordersPerRider),
    [summary?.ordersPerRider]
  );

  const avgDeliveryDisplay = formatAverageDeliveryMinutes(
    summary?.averageDeliveryTime
  );
  const avgSampleSize = Number(summary?.averageDeliveryTime?.sampleSize || 0);
  const totalOrders = Number(summary?.totals?.totalOrders || 0);
  const deliveredOrders = Number(summary?.totals?.deliveredOrders || 0);
  const deliveredSharePct =
    totalOrders > 0 ? ((deliveredOrders / totalOrders) * 100).toFixed(1) : "0.0";

  const hasDateFilter = Boolean(appliedRange.from || appliedRange.to);

  const topbarActions = (
    <button
      type="button"
      onClick={handleRefresh}
      disabled={isLoading}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-60"
    >
      <ArrowClockwise
        size={14}
        weight="bold"
        className={isLoading ? "animate-spin" : ""}
        aria-hidden="true"
      />
      <span>Refresh</span>
    </button>
  );

  return (
    <AdminShell
      title="Reports & Analytics"
      subtitle="Delivery turnaround, cancellation rate, rider throughput, and daily order volume"
      liveStatus={{ mode: "standby" }}
      actions={topbarActions}
    >
      <div className="space-y-6">
        <section
          aria-label="Date range filter"
          className="rounded-lg border border-border bg-surface p-4 shadow-xs"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
                <CalendarBlank size={15} aria-hidden="true" />
                <span>Reporting Window (UTC Order Creation Date)</span>
              </div>
              <div
                role="group"
                aria-label="Quick date range presets"
                className="flex flex-wrap gap-1.5"
              >
                {PRESET_OPTIONS.map((preset) => {
                  const isActive = activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handlePresetClick(preset.id)}
                      className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        isActive
                          ? "border-primary bg-primary text-on-primary"
                          : "border-border bg-bg text-text-secondary hover:bg-surface-muted hover:text-text"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleApplySubmit}
              className="flex flex-wrap items-end gap-3"
              noValidate
            >
              <div className="space-y-1">
                <label
                  htmlFor="report-from-date"
                  className="block text-[11px] font-semibold text-text-muted"
                >
                  From
                </label>
                <input
                  id="report-from-date"
                  type="date"
                  value={draftFrom}
                  onChange={(e) => {
                    setDraftFrom(e.target.value);
                    setValidationError("");
                  }}
                  className="tabular-data min-h-9 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="report-to-date"
                  className="block text-[11px] font-semibold text-text-muted"
                >
                  To
                </label>
                <input
                  id="report-to-date"
                  type="date"
                  value={draftTo}
                  onChange={(e) => {
                    setDraftTo(e.target.value);
                    setValidationError("");
                  }}
                  className="tabular-data min-h-9 rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="inline-flex min-h-9 items-center rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
                >
                  Apply
                </button>
                {hasDateFilter || draftFrom || draftTo ? (
                  <button
                    type="button"
                    onClick={handleClearFilter}
                    className="inline-flex min-h-9 items-center rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </form>
          </div>

          {validationError ? (
            <p
              role="alert"
              className="mt-3 text-xs font-medium text-status-cancelled-text"
            >
              {validationError}
            </p>
          ) : null}
        </section>

        {error ? (
          <ErrorBanner
            title={
              summary
                ? "Report refresh failed (showing last loaded snapshot)"
                : "Unable to load reports summary"
            }
            message={error}
            onRetry={handleRefresh}
          />
        ) : null}

        {viewState === "loading" ? (
          <div className="space-y-4">
            <LoadingSkeleton variant="cards" count={4} label="Loading analytics KPIs" />
            <LoadingSkeleton variant="table" count={4} label="Loading report charts" />
          </div>
        ) : viewState === "error" ? null : viewState === "empty" ? (
          <EmptyState
            icon={Package}
            title="No orders found in this reporting period"
            description={
              hasDateFilter
                ? `No orders were created between ${appliedRange.from || "start"} and ${appliedRange.to || "now"}.`
                : "Orders will appear in analytics as soon as they are created."
            }
            action={
              hasDateFilter ? (
                <button
                  type="button"
                  onClick={handleClearFilter}
                  className="inline-flex min-h-9 items-center rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-muted"
                >
                  View All Time
                </button>
              ) : null
            }
          />
        ) : (
          <>
            <section
              aria-label="Summary KPIs"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <KpiCard
                label="Total Orders"
                value={totalOrders}
                sublabel={
                  hasDateFilter
                    ? `${appliedRange.from || "Beginning"} → ${appliedRange.to || "Present"}`
                    : "All-time created orders"
                }
                icon={Package}
                highlight="primary"
              />
              <KpiCard
                label="Delivered Orders"
                value={deliveredOrders}
                sublabel={`${deliveredSharePct}% completion rate`}
                icon={CheckCircle}
                highlight="success"
              />
              <KpiCard
                label="Avg Delivery Time"
                value={avgDeliveryDisplay}
                sublabel={
                  avgSampleSize > 0
                    ? `Across ${avgSampleSize} delivered orders (min)`
                    : "No completed deliveries in range"
                }
                icon={Clock}
                highlight="accent"
              />
              <KpiCard
                label="Cancellation Rate"
                value={cancellation.percentLabel}
                sublabel={cancellation.ratioLabel}
                icon={WarningCircle}
                highlight="warning"
              />
            </section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section
                aria-labelledby="status-breakdown-heading"
                className="rounded-lg border border-border bg-surface p-4 shadow-xs sm:p-5 lg:col-span-5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <h2
                      id="status-breakdown-heading"
                      className="text-sm font-bold text-text"
                    >
                      Order Status Breakdown
                    </h2>
                    <p className="text-xs text-text-muted">
                      Distribution across all six lifecycle statuses
                    </p>
                  </div>
                  <span className="tabular-data text-xs font-semibold text-text-secondary">
                    {totalOrders} total
                  </span>
                </div>

                <ul className="mt-4 space-y-3">
                  {statusItems.map((item) => (
                    <li key={item.status} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <StatusBadge status={item.status} />
                        <span className="tabular-data font-semibold text-text">
                          {item.count}{" "}
                          <span className="font-normal text-text-muted">
                            ({item.percentage.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${item.count > 0 ? Math.max(3, item.percentage) : 0}%`,
                            backgroundColor: item.dotColor,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section
                aria-labelledby="daily-trend-heading"
                className="rounded-lg border border-border bg-surface p-4 shadow-xs sm:p-5 lg:col-span-7"
              >
                <div className="mb-4">
                  <h2
                    id="daily-trend-heading"
                    className="text-sm font-bold text-text"
                  >
                    Daily Order Trend
                  </h2>
                  <p className="text-xs text-text-muted">
                    Orders grouped by UTC creation date (click or focus a day to
                    inspect)
                  </p>
                </div>

                <DailyOrderTrendChart
                  dailyOrderTrend={summary.dailyOrderTrend}
                />
              </section>
            </div>

            <section
              aria-labelledby="orders-per-rider-heading"
              className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
                <div>
                  <h2
                    id="orders-per-rider-heading"
                    className="text-sm font-bold text-text"
                  >
                    Orders Per Rider
                  </h2>
                  <p className="text-xs text-text-muted">
                    Separates delivered throughput from active assigned orders
                    within the selected period
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                  <Users size={14} aria-hidden="true" />
                  <span className="tabular-data">{riderRows.length} riders</span>
                </span>
              </div>

              {riderRows.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon={Users}
                    title="No riders registered"
                    description="Rider metrics will appear here once rider profiles are configured."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-border text-left text-xs">
                    <thead className="bg-bg text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                      <tr>
                        <th scope="col" className="px-4 py-3 sm:px-5">
                          Rider
                        </th>
                        <th scope="col" className="px-4 py-3">
                          Availability
                        </th>
                        <th scope="col" className="px-4 py-3 text-right">
                          Delivered
                        </th>
                        <th scope="col" className="px-4 py-3 text-right">
                          Active Now
                        </th>
                        <th scope="col" className="px-4 py-3 text-right">
                          Total Assigned
                        </th>
                        <th scope="col" className="hidden px-4 py-3 sm:table-cell sm:w-44 sm:pr-5">
                          Share
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-surface">
                      {riderRows.map((rider) => (
                        <tr key={rider.riderId} className="hover:bg-surface-muted/40">
                          <td className="px-4 py-3 sm:px-5">
                            <p className="font-semibold text-text">
                              {rider.name}
                            </p>
                            <p className="tabular-data text-[11px] text-text-muted">
                              Rider #{rider.riderId} · {rider.email}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge
                              status={rider.isOnline ? "online" : "offline"}
                              compact
                            />
                          </td>
                          <td className="tabular-data px-4 py-3 text-right font-semibold text-text">
                            {rider.deliveredOrders}
                          </td>
                          <td className="tabular-data px-4 py-3 text-right font-medium text-text-secondary">
                            {rider.activeOrders}
                          </td>
                          <td className="tabular-data px-4 py-3 text-right font-bold text-text">
                            {rider.totalAssignedOrders}
                          </td>
                          <td className="hidden px-4 py-3 sm:table-cell sm:pr-5">
                            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{
                                  width: `${rider.totalAssignedOrders > 0 ? Math.max(4, rider.barWidthPct) : 0}%`,
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AdminShell>
  );
}
