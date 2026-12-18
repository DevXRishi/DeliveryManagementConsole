import { memo } from "react";
import { Check, XCircle } from "@phosphor-icons/react";
import { getDeliveryProgressState } from "../../utils/riderHelpers.js";

function DeliveryProgressStepper({ status, compact = false }) {
  const progress = getDeliveryProgressState(status);

  if (progress.isCancelled) {
    return (
      <div
        className="rounded-md border px-3.5 py-2.5 text-xs"
        style={{
          backgroundColor: "var(--color-status-cancelled-bg)",
          borderColor: "var(--color-status-cancelled-border)",
          color: "var(--color-status-cancelled-text)",
        }}
      >
        <div className="flex items-center gap-2 font-semibold">
          <XCircle size={16} weight="bold" aria-hidden="true" />
          <span>{progress.headline}</span>
        </div>
        <p className="mt-1 opacity-90">{progress.description}</p>
      </div>
    );
  }

  return (
    <div
      className={`rounded-md border border-border bg-surface-muted/40 ${
        compact ? "p-3" : "p-3.5"
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-semibold text-text">{progress.headline}</p>
        <p className="text-[11px] text-text-muted">{progress.description}</p>
      </div>

      <ol
        aria-label="Order lifecycle progress"
        className="mt-3 grid grid-cols-5 gap-1.5"
      >
        {progress.steps.map((step) => {
          const isCompleted = step.state === "completed";
          const isCurrent = step.state === "current";

          return (
            <li
              key={step.key}
              aria-current={isCurrent ? "step" : undefined}
              className="flex min-w-0 flex-col items-center text-center"
            >
              <div className="flex w-full items-center">
                <div
                  className={`h-0.5 flex-1 ${
                    step.key === "placed"
                      ? "bg-transparent"
                      : isCompleted || isCurrent
                        ? "bg-primary"
                        : "bg-border-strong"
                  }`}
                />
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold transition-colors ${
                    isCompleted
                      ? "border-primary bg-primary text-on-primary"
                      : isCurrent
                        ? "border-accent bg-accent text-white ring-3 ring-accent/20"
                        : "border-border-strong bg-surface text-text-muted"
                  }`}
                >
                  {isCompleted ? (
                    <Check size={12} weight="bold" aria-hidden="true" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  )}
                </span>
                <div
                  className={`h-0.5 flex-1 ${
                    step.key === "delivered"
                      ? "bg-transparent"
                      : isCompleted
                        ? "bg-primary"
                        : "bg-border-strong"
                  }`}
                />
              </div>
              <span
                className={`mt-1.5 truncate max-w-full text-[11px] leading-tight ${
                  isCurrent
                    ? "font-bold text-text"
                    : isCompleted
                      ? "font-semibold text-text-secondary"
                      : "font-medium text-text-muted"
                }`}
                title={step.label}
              >
                {compact ? step.shortLabel : step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default memo(DeliveryProgressStepper);
