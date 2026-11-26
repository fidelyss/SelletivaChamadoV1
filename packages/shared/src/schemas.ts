import { z } from "zod";
import {
  EVIDENCE_KEYS,
  MAX_ATTACHMENTS_PER_MESSAGE,
  PRIORITIES,
  ROLES,
  TICKET_STATUSES,
} from "./constants";
import { normalizeTag } from "./text";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const idList = z.array(z.string().min(1)).max(MAX_ATTACHMENTS_PER_MESSAGE).default([]);

/* ---------------------------- Chamados ---------------------------- */

export const evidenceSchema = z.object({
  occurredAt: z.iso.datetime({ offset: true }).nullish().transform((v) => v ?? null),
  since: optionalText(300),
  stepsTaken: optionalText(5000),
  previousBehavior: optionalText(5000),
  module: optionalText(200),
  insurer: optionalText(200),
  broker: optionalText(200),
});
export type EvidenceInput = z.input<typeof evidenceSchema>;

export const createTicketSchema = z
  .object({
    title: z.string().trim().min(5, "Escreva um assunto com pelo menos 5 caracteres").max(160),
    description: z
      .string()
      .trim()
      .min(10, "Conte com mais detalhes o que está acontecendo (mínimo 10 caracteres)")
      .max(20000),
    queueId: z.string().min(1, "Escolha o tipo do chamado"),
    categoryId: z.string().nullish().transform((v) => v || null),
    departmentId: z.string().min(1, "Informe o departamento"),
    responsibleName: z.string().trim().min(3, "Informe o nome do responsável").max(120),
    priority: z.enum(PRIORITIES).default("MEDIUM"),
    attachmentIds: idList,
    /** Sugestão da IA que o usuário aceitou (guardada para relatório de acurácia). */
    aiSuggestion: z.record(z.string(), z.unknown()).nullish(),
  })
  .extend(evidenceSchema.shape);
export type CreateTicketInput = z.input<typeof createTicketSchema>;
export type CreateTicket = z.output<typeof createTicketSchema>;

export const updateTicketSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    status: z.enum(TICKET_STATUSES),
    priority: z.enum(PRIORITIES),
    queueId: z.string().min(1),
    categoryId: z.string().nullable(),
    assigneeId: z.string().nullable(),
    dueAt: z.iso.datetime({ offset: true }).nullable(),
  })
  .partial();
export type UpdateTicketInput = z.input<typeof updateTicketSchema>;

export const commentSchema = z.object({
  body: z.string().trim().min(1, "Escreva uma mensagem").max(20000),
  internal: z.boolean().default(false),
  attachmentIds: idList,
});
export type CommentInput = z.input<typeof commentSchema>;

export const TICKET_VIEWS = ["open", "all", "mine", "unassigned", "sla-risk", "closed"] as const;
export type TicketView = (typeof TICKET_VIEWS)[number];

export const ticketListQuerySchema = z.object({
  view: z.enum(TICKET_VIEWS).default("open"),
  queueId: z.string().optional(),
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  departmentId: z.string().optional(),
  assigneeId: z.string().optional(),
  /** "me" = só chamados abertos pelo usuário logado ("Meus chamados", inclusive para a TI) */
  requester: z.literal("me").optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type TicketListQuery = z.input<typeof ticketListQuerySchema>;

/* ----------------------------- Admin ------------------------------ */

const evidenceModeSchema = z.enum(["required", "optional", "hidden"]);

export const queueUpsertSchema = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .transform((v) => normalizeTag(v))
    .refine((v) => v.length >= 2, "Use letras e números (ex.: SMART, RELATORIO)"),
  name: z.string().trim().min(2).max(60),
  description: optionalText(500),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Cor no formato #RRGGBB")
    .default("#1F4E9D"),
  icon: z.string().trim().max(40).default("inbox"),
  aliases: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  defaultAssigneeId: z.string().nullish().transform((v) => v || null),
  active: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(999).default(100),
  evidenceConfig: z.partialRecord(z.enum(EVIDENCE_KEYS), evidenceModeSchema).default({}),
});
export type QueueUpsertInput = z.input<typeof queueUpsertSchema>;

export const categoryUpsertSchema = z.object({
  queueId: z.string().min(1),
  name: z.string().trim().min(2).max(80),
  active: z.boolean().default(true),
});

export const departmentUpsertSchema = z.object({
  name: z.string().trim().min(2).max(80),
  active: z.boolean().default(true),
});

export const userUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    role: z.enum(ROLES),
    departmentId: z.string().nullable(),
    active: z.boolean(),
  })
  .partial();

/* ------------------------------ IA -------------------------------- */

export const triageRequestSchema = z.object({
  text: z.string().trim().min(5, "Conte um pouco mais sobre o problema").max(4000),
});

/** Resultado da triagem (IA ou heurística). */
export interface TriageResult {
  source: "ai" | "heuristic";
  title: string;
  queueId: string | null;
  queueKey: string | null;
  categoryId: string | null;
  priority: (typeof PRIORITIES)[number];
  summary: string;
  /** Perguntas de acompanhamento, cada uma ligada a um campo de evidência. */
  questions: { field: (typeof EVIDENCE_KEYS)[number]; question: string }[];
}

/* ------------------------- E-mail simulado ------------------------ */

export const simulateEmailSchema = z.object({
  fromEmail: z.email(),
  fromName: z.string().trim().max(120).default(""),
  subject: z.string().max(400),
  body: z.string().max(50000).default(""),
});
export type SimulateEmailInput = z.input<typeof simulateEmailSchema>;
