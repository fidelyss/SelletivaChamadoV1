import {
  ChartColumn,
  Bot,
  Clock,
  Flag,
  Globe,
  Inbox,
  Mail,
  Monitor,
  Tag,
  Ticket,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  CHANNEL_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  type Channel,
  type Priority,
  type SlaState,
  type TicketStatus,
} from "@selletiva/shared";
import { cn, hexWithAlpha } from "@/lib/utils";
import { Badge } from "./ui";

const QUEUE_ICONS: Record<string, LucideIcon> = {
  monitor: Monitor,
  "bar-chart": ChartColumn,
  bot: Bot,
  inbox: Inbox,
  tag: Tag,
  wrench: Wrench,
  ticket: Ticket,
  globe: Globe,
};
export const QUEUE_ICON_NAMES = Object.keys(QUEUE_ICONS);

export function QueueIcon({ name, className, style }: { name: string; className?: string; style?: React.CSSProperties }) {
  const Icon = QUEUE_ICONS[name] ?? Inbox;
  return <Icon className={className} style={style} aria-hidden />;
}

export function QueueBadge({ queue, className }: { queue: { name: string; color: string; icon?: string }; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] leading-4 font-medium whitespace-nowrap", className)}
      style={{ background: hexWithAlpha(queue.color, 0.12), color: queue.color }}
    >
      {queue.icon && <QueueIcon name={queue.icon} className="size-3.5" />}
      {queue.name}
    </span>
  );
}

const statusTone: Record<TicketStatus, Parameters<typeof Badge>[0]["tone"]> = {
  NEW: "info",
  IN_PROGRESS: "primary",
  WAITING_USER: "warning",
  WAITING_THIRD_PARTY: "accent",
  RESOLVED: "success",
  CLOSED: "neutral",
  CANCELED: "neutral",
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <Badge tone={statusTone[status]}>{STATUS_LABELS[status]}</Badge>;
}

const priorityStyle: Record<Priority, string> = {
  URGENT: "text-danger",
  IMPORTANT: "text-warning",
  MEDIUM: "text-info",
  LOW: "text-subtle",
};

export function PriorityBadge({ priority, compact }: { priority: Priority; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-[12px] font-medium whitespace-nowrap", priorityStyle[priority])}>
      <Flag className="size-3.5" fill={priority === "URGENT" || priority === "IMPORTANT" ? "currentColor" : "none"} aria-hidden />
      {!compact && PRIORITY_LABELS[priority]}
      {compact && <span className="sr-only">{PRIORITY_LABELS[priority]}</span>}
    </span>
  );
}

const slaLabels: Record<SlaState, string> = {
  ok: "No prazo",
  "at-risk": "Em risco",
  breached: "Estourado",
  met: "Cumprido",
  none: "Sem SLA",
};
const slaTone: Record<SlaState, Parameters<typeof Badge>[0]["tone"]> = {
  ok: "success",
  "at-risk": "warning",
  breached: "danger",
  met: "success",
  none: "neutral",
};

export function SlaChip({ state, label }: { state: SlaState; label?: string }) {
  return (
    <Badge tone={slaTone[state]} title={label}>
      <Clock className="size-3" aria-hidden />
      {label ? `${label}: ` : ""}
      {slaLabels[state]}
    </Badge>
  );
}

export function ChannelBadge({ channel }: { channel: Channel }) {
  const Icon = channel === "EMAIL" ? Mail : Globe;
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-muted" title={`Aberto por ${CHANNEL_LABELS[channel]}`}>
      <Icon className="size-3.5" aria-hidden />
      {CHANNEL_LABELS[channel]}
    </span>
  );
}
