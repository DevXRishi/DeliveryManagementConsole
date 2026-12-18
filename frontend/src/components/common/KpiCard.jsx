export default function KpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  highlight = "neutral",
}) {
  const accentBarStyles = {
    neutral: "bg-border",
    primary: "bg-primary",
    warning: "bg-status-placed-dot",
    accent: "bg-accent",
    success: "bg-status-delivered-dot",
  };

  return (
    <article className="ops-card relative overflow-hidden p-4">
      <div
        className={`absolute inset-x-0 top-0 h-0.5 ${accentBarStyles[highlight] || accentBarStyles.neutral}`}
        aria-hidden="true"
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {label}
          </p>
          <p className="tabular-data mt-1.5 text-2xl font-semibold tracking-tight text-text">
            {value}
          </p>
        </div>
        {Icon ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-muted text-text-secondary">
            <Icon size={18} weight="regular" aria-hidden="true" />
          </div>
        ) : null}
      </div>
      {sublabel ? (
        <p className="mt-2 text-xs text-text-muted">{sublabel}</p>
      ) : null}
    </article>
  );
}
