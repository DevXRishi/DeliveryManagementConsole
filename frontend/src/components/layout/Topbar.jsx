import { List } from "@phosphor-icons/react";
import LiveStatusIndicator from "./LiveStatusIndicator.jsx";

export default function Topbar({
  title,
  subtitle = "",
  workspaceLabel = "",
  onOpenMobileMenu,
  menuButtonRef = null,
  liveStatus = null,
  actions = null,
}) {
  return (
    <header className="sticky top-0 z-10 flex min-h-[60px] flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-4 py-2 lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-text-secondary transition-colors hover:bg-surface-muted hover:text-text lg:hidden"
        >
          <List size={20} weight="regular" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-base font-bold tracking-tight text-text sm:text-lg">
              {title}
            </h1>
            {workspaceLabel ? (
              <span className="hidden rounded-sm border border-border bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted sm:inline-block">
                {workspaceLabel}
              </span>
            ) : null}
          </div>
          {subtitle ? (
            <p className="truncate text-xs text-text-muted">{subtitle}</p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {liveStatus ? <LiveStatusIndicator {...liveStatus} /> : null}
        {actions}
      </div>
    </header>
  );
}
