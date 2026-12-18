import { memo, useMemo, useState } from "react";
import { ChartBar } from "@phosphor-icons/react";
import EmptyState from "../common/EmptyState.jsx";
import { buildDailyTrendChartModel } from "../../utils/reportHelpers.js";

const DailyOrderTrendChart = memo(function DailyOrderTrendChart({
  dailyOrderTrend = [],
}) {
  const [selectedDate, setSelectedDate] = useState(null);

  const model = useMemo(
    () => buildDailyTrendChartModel(dailyOrderTrend),
    [dailyOrderTrend]
  );

  const focusedBar = useMemo(() => {
    if (model.bars.length === 0) {
      return null;
    }
    if (selectedDate) {
      const explicit = model.bars.find((b) => b.date === selectedDate);
      if (explicit) {
        return explicit;
      }
    }
    return model.bars[model.bars.length - 1];
  }, [model.bars, selectedDate]);

  if (model.bars.length === 0) {
    return (
      <EmptyState
        icon={ChartBar}
        title="No daily order trend data"
        description="Orders created within the selected date window will be plotted here by UTC creation date."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: "var(--color-status-delivered-dot)" }}
              aria-hidden="true"
            />
            Delivered
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: "var(--color-primary)" }}
              aria-hidden="true"
            />
            Open / In Progress
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: "var(--color-status-cancelled-dot)" }}
              aria-hidden="true"
            />
            Cancelled
          </span>
        </div>

        {focusedBar ? (
          <div className="tabular-data rounded-md border border-border bg-bg px-2.5 py-1 text-xs text-text-secondary">
            <span className="font-semibold text-text">
              {focusedBar.date}:
            </span>{" "}
            {focusedBar.totalOrders} total · {focusedBar.deliveredOrders}{" "}
            delivered · {focusedBar.cancelledOrders} cancelled
          </div>
        ) : null}
      </div>

      <div className="overflow-x-auto pb-1">
        <div
          role="img"
          aria-label={`Daily order trend bar chart across ${model.bars.length} days, peak ${model.maxTotal} orders`}
          className="flex min-w-max items-end gap-2 rounded-lg border border-border bg-bg/60 px-4 pt-6 pb-3"
        >
          {model.bars.map((bar) => {
            const isSelected = focusedBar?.date === bar.date;
            const barHeightPx = Math.max(8, Math.round((bar.totalHeightPct / 100) * 140));

            return (
              <button
                key={bar.date}
                type="button"
                onClick={() => setSelectedDate(bar.date)}
                onFocus={() => setSelectedDate(bar.date)}
                title={`${bar.date}: ${bar.totalOrders} total, ${bar.deliveredOrders} delivered, ${bar.cancelledOrders} cancelled`}
                className={`group flex min-w-[42px] flex-1 flex-col items-center rounded-md px-1 pt-1 pb-1 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                  isSelected ? "bg-surface shadow-xs" : "hover:bg-surface/70"
                }`}
              >
                <span className="tabular-data mb-1.5 text-[11px] font-semibold text-text">
                  {bar.totalOrders}
                </span>
                <div className="flex h-[144px] w-6 items-end justify-center sm:w-7">
                  <div
                    className="flex w-full flex-col-reverse overflow-hidden rounded-t-sm bg-primary transition-all"
                    style={{ height: `${barHeightPx}px` }}
                  >
                    {bar.deliveredPctOfBar > 0 ? (
                      <div
                        style={{
                          height: `${bar.deliveredPctOfBar}%`,
                          backgroundColor: "var(--color-status-delivered-dot)",
                        }}
                      />
                    ) : null}
                    {bar.cancelledPctOfBar > 0 ? (
                      <div
                        style={{
                          height: `${bar.cancelledPctOfBar}%`,
                          backgroundColor: "var(--color-status-cancelled-dot)",
                        }}
                      />
                    ) : null}
                  </div>
                </div>
                <span className="tabular-data mt-2 text-[10px] font-medium text-text-muted whitespace-nowrap">
                  {bar.shortDate}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export default DailyOrderTrendChart;
