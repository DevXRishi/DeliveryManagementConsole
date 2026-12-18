import { useEffect, useState } from "react";
import { formatDurationSeconds } from "../../utils/formatters.js";
import {
  DEFAULT_AUTO_CANCEL_TIMEOUT_SECONDS,
  getEstimatedAutoCancelState,
} from "../../utils/orderHelpers.js";

export default function OrderCountdownBadge({
  order,
  timeoutSeconds = DEFAULT_AUTO_CANCEL_TIMEOUT_SECONDS,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isPlaced = order?.status === "placed";

  useEffect(() => {
    if (!isPlaced) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [isPlaced]);

  const estimate = getEstimatedAutoCancelState(order, nowMs, timeoutSeconds);
  if (!estimate.isPlaced || estimate.remainingSeconds === null) {
    return null;
  }

  if (estimate.isExpiredEstimate) {
    return (
      <span
        className="tabular-data inline-block text-[11px] font-semibold text-status-cancelled-text"
        title="Estimated 2-minute window elapsed; awaiting server auto-cancel poll"
      >
        Est. timeout reached (awaiting server)
      </span>
    );
  }

  return (
    <span
      className={`tabular-data inline-block text-[11px] font-semibold ${
        estimate.isUrgent
          ? "text-status-cancelled-text"
          : "text-status-placed-text"
      }`}
      title="Estimated time remaining before server auto-cancel (assumes default 120s timeout)"
    >
      Est. {formatDurationSeconds(estimate.remainingSeconds)} left
    </span>
  );
}
