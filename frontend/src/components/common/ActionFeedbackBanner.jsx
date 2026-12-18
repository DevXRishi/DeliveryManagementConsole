import { CheckCircle, WarningCircle, X } from "@phosphor-icons/react";

export default function ActionFeedbackBanner({ feedback, onDismiss }) {
  if (!feedback?.message) {
    return null;
  }

  const isError = feedback.type === "error";
  const bannerStyle = isError
    ? {
        backgroundColor: "var(--color-status-cancelled-bg)",
        borderColor: "var(--color-status-cancelled-border)",
        color: "var(--color-status-cancelled-text)",
      }
    : {
        backgroundColor: "var(--color-status-delivered-bg)",
        borderColor: "var(--color-status-delivered-border)",
        color: "var(--color-status-delivered-text)",
      };

  const Icon = isError ? WarningCircle : CheckCircle;

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      className="flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs font-medium"
      style={bannerStyle}
    >
      <div className="flex items-center gap-2">
        <Icon size={16} weight="bold" className="shrink-0" aria-hidden="true" />
        <span>{feedback.message}</span>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors hover:bg-black/5"
        >
          <X size={14} weight="bold" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
