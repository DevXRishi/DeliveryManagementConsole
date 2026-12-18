import { WarningCircle } from "@phosphor-icons/react";

export default function ErrorBanner({
  title = "Unable to load data",
  message,
  onRetry = null,
}) {
  if (!message) {
    return null;
  }

  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-lg border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      style={{
        backgroundColor: "var(--color-status-cancelled-bg)",
        borderColor: "var(--color-status-cancelled-border)",
        color: "var(--color-status-cancelled-text)",
      }}
    >
      <div className="flex items-start gap-2.5">
        <WarningCircle
          size={18}
          weight="regular"
          className="mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div className="text-sm">
          <p className="font-semibold">{title}</p>
          <p className="mt-0.5 text-xs">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-current/25 bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-surface-muted"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}
