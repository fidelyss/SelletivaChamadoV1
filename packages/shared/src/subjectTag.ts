import { collapseSpaces, normalizeTag } from "./text";

/**
 * Padrão de roteamento por assunto de e-mail (herdado do sistema antigo):
 *
 *   "[SMART] Relatório de comissões não carrega"  -> fila SMART
 *   "[relatório] falta coluna de seguradora"        -> fila RELATORIO
 *   "RE: [#CH-000123] ..."                          -> comentário no chamado 123
 *
 * O parser é tolerante: aceita maiúsculas/minúsculas, acentos, colchetes, parênteses,
 * chaves, aspas retas ou curvas, "TAG:" no início e até a primeira palavra do assunto.
 * As tags válidas (aliases) vêm do banco — o parser apenas encontra candidatos.
 */

export const TICKET_PREFIX = "CH";

/** Formata o número sequencial do chamado: 123 -> "CH-000123". */
export function formatProtocol(ticketNumber: number): string {
  return `${TICKET_PREFIX}-${String(ticketNumber).padStart(6, "0")}`;
}

/** Assunto usado nos e-mails enviados pelo sistema (permite casar as respostas). */
export function buildOutgoingSubject(ticketNumber: number, title: string): string {
  return `[#${formatProtocol(ticketNumber)}] ${title}`;
}

const REPLY_WORDS = "re|res|resp|enc|fw|fwd|tr|aw|wg";
const REPLY_PREFIX_RE = new RegExp(
  `^\\s*(?:(?:${REPLY_WORDS})\\s*(?:\\[\\d+\\]|\\(\\d+\\))?\\s*:\\s*)+`,
  "i",
);
const REPLY_ANYWHERE_RE = new RegExp(`(?:^|[\\s\\]])(?:${REPLY_WORDS})\\s*:`, "i");

const TICKET_REF_RE = new RegExp(
  `(?:\\[\\s*#?\\s*|#\\s*)${TICKET_PREFIX}\\s*-?\\s*(\\d{1,9})\\s*\\]?`,
  "i",
);
const TICKET_REF_RE_GLOBAL = new RegExp(TICKET_REF_RE.source, "gi");

/** Conteúdo entre delimitadores: [x] (x) {x} <x> "x" 'x' “x” ‘x’ «x» */
const DELIMITED_RE =
  /\[([^[\]\r\n]{1,40})\]|\(([^()\r\n]{1,40})\)|\{([^{}\r\n]{1,40})\}|<([^<>\r\n]{1,40})>|"([^"\r\n]{1,40})"|'([^'\r\n]{1,40})'|“([^“”\r\n]{1,40})”|‘([^‘’\r\n]{1,40})’|«([^«»\r\n]{1,40})»/gu;

/** "SMART: ..." / "Smart - ..." no início do assunto. */
const PREFIX_RE = /^([\p{L}\p{N}][\p{L}\p{N} _.]{0,29}?)\s*[:\-–—|]\s*/u;

/** Primeira palavra do assunto. */
const LEADING_WORD_RE = /^([\p{L}\p{N}]+)/u;

export type TagCandidateKind = "delimited" | "prefix" | "leading-word";

export interface TagCandidate {
  /** Texto como veio no assunto (sem delimitadores). */
  raw: string;
  /** Texto normalizado para comparação (ex.: "RELATORIO"). */
  normalized: string;
  kind: TagCandidateKind;
  /** Trecho completo encontrado (com delimitadores), usado para limpar o título. */
  match: string;
}

export interface SubjectRouting {
  original: string;
  /** Assunto limpo: sem RE:/ENC:, sem a tag reconhecida e sem a referência do chamado. */
  title: string;
  isReply: boolean;
  /** Número do chamado referenciado no assunto (ex.: [#CH-000123] -> 123). */
  ticketNumber: number | null;
  /** Valor associado ao alias reconhecido (normalmente o id da fila). */
  queueId: string | null;
  matched: TagCandidate | null;
  candidates: TagCandidate[];
}

export interface RouteOptions {
  /** Considera a primeira palavra do assunto como tag ("Relatório de vendas não abre"). Padrão: true. */
  matchLeadingWord?: boolean;
}

export const EMPTY_SUBJECT_TITLE = "(sem assunto)";

function stripReplyPrefixes(value: string): string {
  let current = value;
  for (;;) {
    const next = current.replace(REPLY_PREFIX_RE, "").replace(/^[\s\-–—:|]+/, "");
    if (next === current) return current;
    current = next;
  }
}

export function extractTicketNumber(subject: string): number | null {
  const m = TICKET_REF_RE.exec(subject);
  if (!m?.[1]) return null;
  const n = Number.parseInt(m[1], 10);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Lista todos os candidatos a tag, na ordem de prioridade em que serão testados. */
export function extractTagCandidates(subject: string): TagCandidate[] {
  const delimited: TagCandidate[] = [];
  const withoutRefs = subject.replace(TICKET_REF_RE_GLOBAL, " ");

  for (const m of withoutRefs.matchAll(DELIMITED_RE)) {
    const inner = m.slice(1).find((g) => g !== undefined);
    if (!inner) continue;
    const whole = normalizeTag(inner);
    if (whole) delimited.push({ raw: inner.trim(), normalized: whole, kind: "delimited", match: m[0] });
    // "[SMART/RELATORIO]" -> testa também cada parte
    const parts = inner.split(/[/,;|+]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) {
      for (const part of parts) {
        const n = normalizeTag(part);
        if (n) delimited.push({ raw: part, normalized: n, kind: "delimited", match: m[0] });
      }
    }
  }

  const head = stripReplyPrefixes(withoutRefs).trimStart();
  const result: TagCandidate[] = [...delimited];

  const prefix = PREFIX_RE.exec(head);
  if (prefix?.[1]) {
    const n = normalizeTag(prefix[1]);
    if (n) result.push({ raw: prefix[1].trim(), normalized: n, kind: "prefix", match: prefix[0] });
  }

  const leading = LEADING_WORD_RE.exec(head);
  if (leading?.[1]) {
    const n = normalizeTag(leading[1]);
    if (n) result.push({ raw: leading[1], normalized: n, kind: "leading-word", match: leading[0] });
  }

  return result;
}

function cleanTitle(subject: string, matched: TagCandidate | null): string {
  let title = subject.replace(TICKET_REF_RE_GLOBAL, " ");
  title = stripReplyPrefixes(title);

  if (matched) {
    const removeWord =
      matched.kind !== "leading-word" ||
      // "SMART erro no login" -> remove; "Relatório de vendas..." -> mantém (faz parte da frase)
      (matched.raw.length >= 3 && matched.raw === matched.raw.toUpperCase());
    if (removeWord) {
      const idx = title.indexOf(matched.match);
      if (idx >= 0) title = title.slice(0, idx) + " " + title.slice(idx + matched.match.length);
    }
  }

  title = stripReplyPrefixes(collapseSpaces(title));
  title = title.replace(/^[\s\-–—:|]+/, "").replace(/[\s\-–—:|]+$/, "");
  return collapseSpaces(title) || EMPTY_SUBJECT_TITLE;
}

/**
 * Decide para qual fila um e-mail vai, a partir do assunto.
 * @param aliases mapa alias normalizado -> id da fila (use {@link buildAliasIndex})
 */
export function routeSubject(
  subject: string | null | undefined,
  aliases: ReadonlyMap<string, string>,
  options: RouteOptions = {},
): SubjectRouting {
  const original = subject ?? "";
  const matchLeadingWord = options.matchLeadingWord ?? true;
  const candidates = extractTagCandidates(original);

  let matched: TagCandidate | null = null;
  let queueId: string | null = null;
  for (const c of candidates) {
    if (c.kind === "leading-word" && !matchLeadingWord) continue;
    const q = aliases.get(c.normalized);
    if (q) {
      matched = c;
      queueId = q;
      break;
    }
  }

  return {
    original,
    title: cleanTitle(original, matched),
    isReply: REPLY_ANYWHERE_RE.test(original.slice(0, 60)),
    ticketNumber: extractTicketNumber(original),
    queueId,
    matched,
    candidates,
  };
}

/** Monta o índice de aliases (normalizados) a partir das filas cadastradas. */
export function buildAliasIndex(
  queues: Iterable<{ id: string; key: string; aliases: Iterable<string> }>,
): Map<string, string> {
  const index = new Map<string, string>();
  for (const q of queues) {
    const keyNorm = normalizeTag(q.key);
    if (keyNorm && !index.has(keyNorm)) index.set(keyNorm, q.id);
    for (const alias of q.aliases) {
      const n = normalizeTag(alias);
      if (n && !index.has(n)) index.set(n, q.id);
    }
  }
  return index;
}
