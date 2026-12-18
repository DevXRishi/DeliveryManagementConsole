import { Tray } from "@phosphor-icons/react";

export default function EmptyState({
  title = "No records found",
  description = "Matching items will appear here once available.",
  icon: Icon = Tray,
  action = null,
}) {
  return (
    <div className="ops-card flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-muted text-text-muted">
        <Icon size={22} weight="regular" aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-text">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-text-muted">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
