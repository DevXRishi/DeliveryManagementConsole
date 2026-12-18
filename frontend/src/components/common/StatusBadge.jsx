import { getStatusMeta } from "../../utils/statusConfig";

export default function StatusBadge({ status, compact = false, title }) {
  const meta = getStatusMeta(status);
  const text = compact ? meta.shortLabel : meta.label;

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold leading-5 whitespace-nowrap"
      style={meta.badgeStyle}
      title={title || meta.description || text}
    >
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: meta.dotColor }}
        aria-hidden="true"
      />
      <span>{text}</span>
    </span>
  );
}
