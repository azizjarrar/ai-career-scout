// Semantic status pill badge using CSS token classes only.
interface StatusBadgeProps {
  label: string;
  tone?: "ok" | "warn" | "danger" | "brand" | "muted";
}

const TONE_CLASSES: Record<NonNullable<StatusBadgeProps["tone"]>, string> = {
  ok: "bg-status-ok-soft text-status-ok border-rule",
  warn: "bg-status-warn-soft text-status-warn border-rule",
  danger: "bg-status-danger-soft text-status-danger border-rule",
  brand: "bg-brand-soft text-brand border-rule",
  muted: "bg-status-muted-soft text-status-muted border-rule",
};

export function toneForStatus(status: string): NonNullable<StatusBadgeProps["tone"]> {
  if (["COMPLETED", "SENT", "REPLIED", "APPROVED", "ONLINE", "LIVE", "DONE"].includes(status)) {
    return "ok";
  }
  if (["PENDING_APPROVAL", "FOLLOW_UP_PENDING", "DRY_RUN", "RUNNING", "PAUSED"].includes(status)) {
    return "warn";
  }
  if (["FAILED", "ERROR", "OFFLINE", "MISSING"].includes(status)) return "danger";
  if (["QUALIFIED", "ENRICHED", "TECHNICAL"].includes(status)) return "brand";
  return "muted";
}

export function StatusBadge({ label, tone }: StatusBadgeProps) {
  const resolved = tone ?? toneForStatus(label);
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${TONE_CLASSES[resolved]}`}
    >
      {label}
    </span>
  );
}
