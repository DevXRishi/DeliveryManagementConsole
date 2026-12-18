import { Pause, Play } from "@phosphor-icons/react";
import { formatTime } from "../../utils/formatters.js";

const MODE_CONFIG = {
  live: {
    label: "Live",
    dotClass: "bg-rider-online-dot",
    containerStyle: {
      backgroundColor: "var(--color-rider-online-bg)",
      borderColor: "var(--color-rider-online-border)",
      color: "var(--color-rider-online-text)",
    },
  },
  paused: {
    label: "Paused",
    dotClass: "bg-rider-offline-dot",
    containerStyle: {
      backgroundColor: "var(--color-surface-muted)",
      borderColor: "var(--color-border-strong)",
      color: "var(--color-text-muted)",
    },
  },
  stale: {
    label: "Stale",
    dotClass: "bg-status-placed-dot",
    containerStyle: {
      backgroundColor: "var(--color-status-placed-bg)",
      borderColor: "var(--color-status-placed-border)",
      color: "var(--color-status-placed-text)",
    },
  },
  standby: {
    label: "Auth Active · Polling Pending",
    dotClass: "bg-primary",
    containerStyle: {
      backgroundColor: "var(--color-surface-muted)",
      borderColor: "var(--color-border)",
      color: "var(--color-text-secondary)",
    },
  },
};

export default function LiveStatusIndicator({
  mode = "standby",
  intervalLabel = "2s",
  lastUpdated = null,
  onTogglePause = null,
}) {
  const config = MODE_CONFIG[mode] || MODE_CONFIG.standby;
  const formattedTime = lastUpdated ? formatTime(lastUpdated) : null;

  return (
    <div
      className="inline-flex min-h-9 items-center gap-2 rounded-md border px-3 py-1 text-xs font-medium"
      style={config.containerStyle}
      aria-live="polite"
    >
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${config.dotClass}`}
        aria-hidden="true"
      />
      <span className="font-semibold whitespace-nowrap">
        {config.label}
        {mode === "live" && intervalLabel ? ` · ${intervalLabel}` : ""}
      </span>
      {formattedTime ? (
        <span className="tabular-data hidden border-l border-current/20 pl-2 text-[11px] opacity-85 sm:inline">
          Updated {formattedTime}
        </span>
      ) : null}
      {onTogglePause ? (
        <button
          type="button"
          onClick={onTogglePause}
          aria-pressed={mode === "paused"}
          aria-label={
            mode === "paused" ? "Resume live updates" : "Pause live updates"
          }
          className="ml-0.5 inline-flex min-h-7 min-w-7 items-center justify-center rounded border border-current/20 bg-white px-1.5 text-[11px] font-semibold transition-colors hover:bg-surface-muted"
          title={mode === "paused" ? "Resume updates" : "Pause updates"}
        >
          {mode === "paused" ? (
            <Play size={12} weight="fill" aria-hidden="true" />
          ) : (
            <Pause size={12} weight="fill" aria-hidden="true" />
          )}
        </button>
      ) : null}
    </div>
  );
}
