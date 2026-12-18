import { Package } from "@phosphor-icons/react";

export default function SessionLoadingScreen({
  message = "Verifying your session...",
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div
        role="status"
        aria-live="polite"
        className="ops-card flex w-full max-w-sm flex-col items-center p-6 text-center"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-on-primary">
          <Package size={20} weight="bold" aria-hidden="true" />
        </div>
        <p className="mt-3 text-[11px] font-semibold tracking-wide text-text-muted">
          BeRAM Pvt Ltd
        </p>
        <h1 className="mt-0.5 text-sm font-bold text-text">
          Delivery Management Console
        </h1>
        <p className="mt-1 text-xs text-text-muted">{message}</p>
        <div
          className="mt-4 h-1.5 w-36 overflow-hidden rounded-full bg-surface-muted"
          aria-hidden="true"
        >
          <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}
