export const ORDER_STATUSES = [
  "placed",
  "accepted",
  "rider_assigned",
  "picked_up",
  "delivered",
  "cancelled",
];

export const ORDER_STATUS_META = {
  placed: {
    label: "Placed",
    shortLabel: "Placed",
    description: "Awaiting admin acceptance",
    badgeStyle: {
      backgroundColor: "var(--color-status-placed-bg)",
      borderColor: "var(--color-status-placed-border)",
      color: "var(--color-status-placed-text)",
    },
    dotColor: "var(--color-status-placed-dot)",
  },
  accepted: {
    label: "Accepted (Queued)",
    shortLabel: "Queued",
    description: "Accepted and waiting for rider capacity",
    badgeStyle: {
      backgroundColor: "var(--color-status-accepted-bg)",
      borderColor: "var(--color-status-accepted-border)",
      color: "var(--color-status-accepted-text)",
    },
    dotColor: "var(--color-status-accepted-dot)",
  },
  rider_assigned: {
    label: "Rider Assigned",
    shortLabel: "Assigned",
    description: "Rider en route to store",
    badgeStyle: {
      backgroundColor: "var(--color-status-assigned-bg)",
      borderColor: "var(--color-status-assigned-border)",
      color: "var(--color-status-assigned-text)",
    },
    dotColor: "var(--color-status-assigned-dot)",
  },
  picked_up: {
    label: "Picked Up",
    shortLabel: "Picked Up",
    description: "Rider en route to customer",
    badgeStyle: {
      backgroundColor: "var(--color-status-picked-bg)",
      borderColor: "var(--color-status-picked-border)",
      color: "var(--color-status-picked-text)",
    },
    dotColor: "var(--color-status-picked-dot)",
  },
  delivered: {
    label: "Delivered",
    shortLabel: "Delivered",
    description: "Completed at customer destination",
    badgeStyle: {
      backgroundColor: "var(--color-status-delivered-bg)",
      borderColor: "var(--color-status-delivered-border)",
      color: "var(--color-status-delivered-text)",
    },
    dotColor: "var(--color-status-delivered-dot)",
  },
  cancelled: {
    label: "Cancelled",
    shortLabel: "Cancelled",
    description: "Cancelled manually or after timeout",
    badgeStyle: {
      backgroundColor: "var(--color-status-cancelled-bg)",
      borderColor: "var(--color-status-cancelled-border)",
      color: "var(--color-status-cancelled-text)",
    },
    dotColor: "var(--color-status-cancelled-dot)",
  },
};

export const RIDER_AVAILABILITY_META = {
  online: {
    label: "Online",
    shortLabel: "Online",
    description: "Eligible for automatic dispatch",
    badgeStyle: {
      backgroundColor: "var(--color-rider-online-bg)",
      borderColor: "var(--color-rider-online-border)",
      color: "var(--color-rider-online-text)",
    },
    dotColor: "var(--color-rider-online-dot)",
  },
  offline: {
    label: "Offline",
    shortLabel: "Offline",
    description: "Unavailable for new assignments",
    badgeStyle: {
      backgroundColor: "var(--color-rider-offline-bg)",
      borderColor: "var(--color-rider-offline-border)",
      color: "var(--color-rider-offline-text)",
    },
    dotColor: "var(--color-rider-offline-dot)",
  },
};

export function getStatusMeta(status) {
  return (
    ORDER_STATUS_META[status] ||
    RIDER_AVAILABILITY_META[status] || {
      label: String(status || "Unknown"),
      shortLabel: String(status || "Unknown"),
      description: "",
      badgeStyle: {
        backgroundColor: "var(--color-surface-muted)",
        borderColor: "var(--color-border)",
        color: "var(--color-text-muted)",
      },
      dotColor: "var(--color-text-muted)",
    }
  );
}
