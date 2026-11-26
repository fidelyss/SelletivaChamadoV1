import { PRIORITIES, type EvidenceKey, type Priority } from "./constants";
import { normalizeTag } from "./text";

/**
 * Lê campos no formato "Rótulo: valor" do corpo de um e-mail.
 * O guia "Como abrir chamado" traz um modelo com estes rótulos; quem usar o modelo
 * já tem o chamado completo sem precisar entrar no portal.
 *
 *   Departamento: Financeiro
 *   Responsável: Maria Souza
 *   Desde quando: hoje às 12h
 *   Como está executando: Relatórios > Comissões > Gerar
 */
export type BodyFieldKey = EvidenceKey | "department" | "responsibleName" | "priority";

const LABELS: Record<BodyFieldKey, string[]> = {
  department: ["departamento", "setor", "area"],
  responsibleName: ["responsavel", "nome do responsavel", "solicitante", "nome"],
  priority: ["prioridade", "urgencia"],
  occurredAt: ["quando aconteceu", "data e hora", "data/hora", "horario", "hora", "quando ocorreu"],
  since: ["desde quando", "desde"],
  stepsTaken: ["como esta executando", "como executa", "passo a passo", "passos", "como esta fazendo"],
  previousBehavior: ["como era antes", "como funcionava antes", "antes"],
  module: ["sistema", "modulo", "sistema/modulo", "tela", "relatorio"],
  insurer: ["seguradora"],
  broker: ["corretor", "corretora"],
};

const LABEL_INDEX = new Map<string, BodyFieldKey>();
for (const [key, labels] of Object.entries(LABELS) as [BodyFieldKey, string[]][]) {
  for (const l of labels) LABEL_INDEX.set(normalizeTag(l), key);
}

const LINE_RE = /^\s*[-*•]?\s*([\p{L}][\p{L}\s/]{1,40}?)\s*[:=]\s*(.*)$/u;

export type BodyFields = Partial<Record<BodyFieldKey, string>>;

export function parseBodyFields(text: string): BodyFields {
  const result: BodyFields = {};
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let current: BodyFieldKey | null = null;

  for (const line of lines) {
    const m = LINE_RE.exec(line);
    const key = m?.[1] ? LABEL_INDEX.get(normalizeTag(m[1])) : undefined;
    if (m && key) {
      current = result[key] === undefined ? key : null;
      if (current) result[current] = (m[2] ?? "").trim();
      continue;
    }
    if (!line.trim()) {
      current = null;
      continue;
    }
    // continuação de um campo multi-linha
    if (current && (current === "stepsTaken" || current === "previousBehavior")) {
      result[current] = `${result[current] ?? ""}\n${line.trim()}`.trim();
    } else {
      current = null;
    }
  }

  for (const k of Object.keys(result) as BodyFieldKey[]) {
    if (!result[k]) delete result[k];
  }
  return result;
}

/** "Urgente" -> URGENT; desconhecido -> null */
export function parsePriority(value: string | undefined | null): Priority | null {
  if (!value) return null;
  const n = normalizeTag(value);
  const map: Record<string, Priority> = {
    URGENTE: "URGENT",
    URGENT: "URGENT",
    IMPORTANTE: "IMPORTANT",
    ALTA: "IMPORTANT",
    MEDIA: "MEDIUM",
    NORMAL: "MEDIUM",
    BAIXA: "LOW",
  };
  const p = map[n];
  return p && (PRIORITIES as readonly string[]).includes(p) ? p : null;
}

/**
 * Converte "26/11/2026 12:30", "26/11 12h", "2026-11-26T12:30" em ISO (horário de Brasília).
 * Retorna null se não reconhecer — o texto original continua guardado em "since".
 */
export function parseBrazilianDateTime(value: string | undefined | null, now: Date = new Date()): string | null {
  if (!value) return null;
  const v = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(v);
  if (iso) {
    const [, y, mo, d, h, mi] = iso;
    return toIso(Number(y), Number(mo), Number(d), Number(h), Number(mi));
  }
  const br = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s*(?:as|às|a|-)?\s*(\d{1,2})(?:[:h](\d{2})?)?\s*h?)?/i.exec(v);
  if (br) {
    const [, d, mo, yRaw, h, mi] = br;
    let y = yRaw ? Number(yRaw) : now.getUTCFullYear();
    if (y < 100) y += 2000;
    return toIso(y, Number(mo), Number(d), h ? Number(h) : 0, mi ? Number(mi) : 0);
  }
  return null;
}

function toIso(y: number, mo: number, d: number, h: number, mi: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const date = new Date(Date.UTC(y, mo - 1, d, h + 3, mi)); // UTC-3
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
