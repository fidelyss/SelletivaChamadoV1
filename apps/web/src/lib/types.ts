import type {
  Channel,
  EvidenceConfig,
  Priority,
  Role,
  SlaState,
  TicketStatus,
} from "@selletiva/shared";

export interface Me {
  id: string;
  email: string;
  name: string;
  role: Role;
  departmentId: string | null;
  departmentName: string | null;
  jobTitle: string | null;
}

export interface AuthConfig {
  microsoft: boolean;
  devLogin: boolean;
  local: boolean;
}

export interface Meta {
  appName: string;
  aiEnabled: boolean;
  mailboxConfigured: boolean;
  mailboxAddress: string | null;
  devLogin: boolean;
}

export interface DevUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: { name: string } | null;
}

export interface QueueLite {
  id: string;
  key: string;
  name: string;
  color: string;
  icon: string;
}

export interface Queue extends QueueLite {
  description: string | null;
  isDefault: boolean;
  sortOrder: number;
  evidenceConfig: EvidenceConfig;
  categories: { id: string; name: string }[];
  aliases?: string[];
  defaultAssignee?: { id: string; name: string } | null;
}

export interface Department {
  id: string;
  name: string;
}

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface TicketSummary {
  id: string;
  number: number;
  protocol: string;
  title: string;
  status: TicketStatus;
  priority: Priority;
  channel: Channel;
  queue: QueueLite;
  category: { id: string; name: string } | null;
  requester: { id: string; name: string; email: string };
  responsibleName: string | null;
  department: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  missingInfo: boolean;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  firstResponseDueAt: string | null;
  resolutionDueAt: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  dueAt: string | null;
  satisfaction: number | null;
  sla: { firstResponse: SlaState; resolution: SlaState };
  counts: { comments: number; attachments: number };
}

export interface TicketList {
  total: number;
  page: number;
  pageSize: number;
  items: TicketSummary[];
}

export interface AttachmentInfo {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  isInline?: boolean;
  createdAt?: string;
}

export interface TicketComment {
  id: string;
  body: string;
  bodyHtml: string | null;
  internal: boolean;
  channel: Channel;
  createdAt: string;
  author: { id: string; name: string; role: Role } | null;
  attachments: AttachmentInfo[];
}

export interface TicketEvent {
  id: string;
  type: string;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
  actor: { id: string; name: string } | null;
}

export interface TicketDetail extends Omit<TicketSummary, "queue"> {
  queue: QueueLite & { evidenceConfig: EvidenceConfig };
  description: string;
  descriptionHtml: string | null;
  evidence: {
    occurredAt: string | null;
    since: string | null;
    stepsTaken: string | null;
    previousBehavior: string | null;
    module: string | null;
    insurer: string | null;
    broker: string | null;
  };
  aiSummary: string | null;
  satisfactionComment: string | null;
  attachments: AttachmentInfo[];
  comments: TicketComment[];
  events: TicketEvent[];
  permissions: {
    canEdit: boolean;
    canComment: boolean;
    canInternalNote: boolean;
    canRate: boolean;
    canCompleteInfo: boolean;
  };
}

export interface TicketCounts {
  open: number;
  mine: number;
  unassigned: number;
  slaRisk: number;
  queues: Record<string, number>;
}

export interface Dashboard {
  period: { from: string; to: string };
  kpis: {
    open: number;
    new: number;
    inProgress: number;
    waiting: number;
    breachedOpen: number;
    importantStalled: number;
    createdInPeriod: number;
    resolvedInPeriod: number;
    avgFirstResponseMinutes: number | null;
    avgResolutionMinutes: number | null;
    slaMetRate: number | null;
    satisfactionAvg: number | null;
    satisfactionCount: number;
  };
  byQueue: { id: string; name: string; color: string; created: number; open: number }[];
  byDepartment: { name: string; count: number }[];
  byCategory: { name: string; count: number }[];
  byAssignee: { name: string; resolved: number; open: number }[];
  byChannel: { name: string; count: number }[];
  monthly: { month: string; created: number; resolved: number }[];
  stalled: TicketSummary[];
}

export interface AdminQueue {
  id: string;
  key: string;
  name: string;
  description: string | null;
  color: string;
  icon: string;
  active: boolean;
  isDefault: boolean;
  sortOrder: number;
  evidenceConfig: EvidenceConfig;
  defaultAssigneeId: string | null;
  defaultAssignee: { id: string; name: string } | null;
  aliases: string[];
  categories: { id: string; name: string; active: boolean; queueId: string }[];
  ticketCount: number;
}

export interface AdminDepartment {
  id: string;
  name: string;
  active: boolean;
  _count: { users: number; tickets: number };
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  jobTitle: string | null;
  lastLoginAt: string | null;
  department: { id: string; name: string } | null;
  _count: { requested: number; assigned: number };
}

export interface SlaConfig {
  policies: { priority: Priority; firstResponseMinutes: number; resolutionMinutes: number }[];
  holidays: { date: string; name: string }[];
}

export interface EmailLogItem {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  fromEmail: string;
  fromName: string | null;
  toEmails: string[];
  subject: string;
  status: "PENDING" | "SENT" | "FAILED" | "SIMULATED" | null;
  outcome: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  processedAt: string | null;
  ticket: { id: string; number: number } | null;
}

export interface InboundResult {
  outcome: "created" | "commented" | "ignored" | "duplicate";
  reason?: string;
  ticketId?: string;
  ticketNumber?: number;
  queueKey?: string;
}

export interface UploadedFile {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
}
