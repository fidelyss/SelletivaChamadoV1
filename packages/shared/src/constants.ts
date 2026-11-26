export const TICKET_STATUSES = [
  "NEW",
  "IN_PROGRESS",
  "WAITING_USER",
  "WAITING_THIRD_PARTY",
  "RESOLVED",
  "CLOSED",
  "CANCELED",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  NEW: "Novo",
  IN_PROGRESS: "Em atendimento",
  WAITING_USER: "Aguardando usuário",
  WAITING_THIRD_PARTY: "Aguardando terceiro",
  RESOLVED: "Resolvido",
  CLOSED: "Fechado",
  CANCELED: "Cancelado",
};

/** Status considerados "em aberto" (contam para fila, SLA e dashboard). */
export const OPEN_STATUSES: readonly TicketStatus[] = [
  "NEW",
  "IN_PROGRESS",
  "WAITING_USER",
  "WAITING_THIRD_PARTY",
];

export const FINAL_STATUSES: readonly TicketStatus[] = ["RESOLVED", "CLOSED", "CANCELED"];

export const PRIORITIES = ["URGENT", "IMPORTANT", "MEDIUM", "LOW"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Mesmos rótulos do Microsoft Planner, que a equipe já usa. */
export const PRIORITY_LABELS: Record<Priority, string> = {
  URGENT: "Urgente",
  IMPORTANT: "Importante",
  MEDIUM: "Média",
  LOW: "Baixa",
};

export const ROLES = ["REQUESTER", "AGENT", "MANAGER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  REQUESTER: "Solicitante",
  AGENT: "Técnico",
  MANAGER: "Gestor",
  ADMIN: "Administrador",
};

/** Papéis da equipe de TI (veem o painel de filas). */
export const STAFF_ROLES: readonly Role[] = ["AGENT", "MANAGER", "ADMIN"];

export const CHANNELS = ["EMAIL", "PORTAL"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = { EMAIL: "E-mail", PORTAL: "Portal" };

/* ------------------------------------------------------------------ */
/* Evidências — as perguntas que o chefe pediu para todo chamado       */
/* ------------------------------------------------------------------ */

export const EVIDENCE_KEYS = [
  "occurredAt",
  "since",
  "stepsTaken",
  "previousBehavior",
  "module",
  "insurer",
  "broker",
] as const;
export type EvidenceKey = (typeof EVIDENCE_KEYS)[number];

export interface EvidenceFieldDef {
  key: EvidenceKey;
  label: string;
  help: string;
  placeholder: string;
  type: "datetime" | "text" | "textarea";
}

export const EVIDENCE_FIELDS: readonly EvidenceFieldDef[] = [
  {
    key: "occurredAt",
    label: "Quando aconteceu? (data e hora)",
    help: "A hora exata ajuda a cruzar com processamentos e logs do sistema.",
    placeholder: "",
    type: "datetime",
  },
  {
    key: "since",
    label: "Desde quando isso acontece?",
    help: "Ex.: desde hoje ao meio-dia, há uma semana, desde a última atualização.",
    placeholder: "Ex.: desde hoje às 12h",
    type: "text",
  },
  {
    key: "stepsTaken",
    label: "Como você está executando? (passo a passo)",
    help: "Conte em poucas palavras: qual tela/módulo, quais filtros, em qual botão clicou.",
    placeholder: "Ex.: Relatórios > Comissões > filtro de data 01/11 a 25/11 > Gerar",
    type: "textarea",
  },
  {
    key: "previousBehavior",
    label: "Como funcionava antes?",
    help: "O que acontecia quando estava funcionando normalmente.",
    placeholder: "Ex.: o relatório abria em poucos segundos com todas as colunas",
    type: "textarea",
  },
  {
    key: "module",
    label: "Sistema / módulo / relatório",
    help: "Onde o problema acontece.",
    placeholder: "Ex.: Selletiva Smart > Relatórios > Comissões",
    type: "text",
  },
  {
    key: "insurer",
    label: "Seguradora envolvida",
    help: "Se acontece só com uma seguradora específica, informe qual.",
    placeholder: "Ex.: Porto Seguro",
    type: "text",
  },
  {
    key: "broker",
    label: "Corretor envolvido",
    help: "Se acontece só com um corretor específico, informe qual.",
    placeholder: "Nome ou código do corretor",
    type: "text",
  },
];

export type EvidenceMode = "required" | "optional" | "hidden";
export type EvidenceConfig = Record<EvidenceKey, EvidenceMode>;

export const DEFAULT_EVIDENCE_CONFIG: EvidenceConfig = {
  occurredAt: "optional",
  since: "required",
  stepsTaken: "required",
  previousBehavior: "optional",
  module: "optional",
  insurer: "optional",
  broker: "optional",
};

export function resolveEvidenceConfig(partial: unknown): EvidenceConfig {
  const result: EvidenceConfig = { ...DEFAULT_EVIDENCE_CONFIG };
  if (partial && typeof partial === "object") {
    for (const key of EVIDENCE_KEYS) {
      const v = (partial as Record<string, unknown>)[key];
      if (v === "required" || v === "optional" || v === "hidden") result[key] = v;
    }
  }
  return result;
}

/** Retorna as chaves obrigatórias que ficaram vazias. */
export function missingEvidence(
  config: EvidenceConfig,
  values: Partial<Record<EvidenceKey, string | null | undefined>>,
): EvidenceKey[] {
  return EVIDENCE_KEYS.filter((k) => config[k] === "required" && !values[k]?.toString().trim());
}

/* ------------------------------------------------------------------ */
/* Anexos                                                              */
/* ------------------------------------------------------------------ */

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 20;

export const ALLOWED_ATTACHMENT_MIME = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-outlook",
  "message/rfc822",
  "video/mp4",
  "video/webm",
] as const;

export function isAllowedAttachment(mime: string): boolean {
  return (ALLOWED_ATTACHMENT_MIME as readonly string[]).includes(mime.toLowerCase());
}
