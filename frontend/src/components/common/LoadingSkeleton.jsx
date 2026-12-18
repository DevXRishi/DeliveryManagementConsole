export default function LoadingSkeleton({
  variant = "table",
  count = 4,
  label = "Loading content",
}) {
  if (variant === "cards") {
    return (
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
        aria-busy="true"
        aria-label={label}
      >
        {Array.from({ length: count }).map((_, index) => (
          <div key={index} className="ops-card animate-pulse p-4">
            <div className="h-3 w-24 rounded bg-surface-muted" />
            <div className="mt-3 h-7 w-16 rounded bg-surface-muted" />
            <div className="mt-3 h-3 w-32 rounded bg-surface-muted" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="ops-card animate-pulse divide-y divide-border"
      aria-busy="true"
      aria-label={label}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="flex items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-3">
            <div className="h-4 w-16 rounded bg-surface-muted" />
            <div className="h-4 w-36 rounded bg-surface-muted" />
          </div>
          <div className="flex items-center gap-3">
            <div className="h-5 w-24 rounded bg-surface-muted" />
            <div className="h-4 w-20 rounded bg-surface-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
