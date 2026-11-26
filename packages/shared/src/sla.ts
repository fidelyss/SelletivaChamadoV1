import type { Priority } from "./constants";

/**
 * Cálculo de prazos de SLA em horário comercial.
 * O Brasil não tem horário de verão desde 2019, então usamos um deslocamento fixo de UTC
 * (America/Sao_Paulo = -180 min), o que deixa o cálculo determinístico mesmo com o servidor em UTC.
 */
export interface BusinessCalendar {
  /** Minutos do dia em que o expediente começa (480 = 08:00). */
  startMinute: number;
  /** Minutos do dia em que o expediente termina (1080 = 18:00). */
  endMinute: number;
  /** Dias úteis (0 = domingo … 6 = sábado). */
  workDays: readonly number[];
  /** Feriados no formato YYYY-MM-DD (data local). */
  holidays: readonly string[];
  utcOffsetMinutes: number;
}

export const DEFAULT_CALENDAR: BusinessCalendar = {
  startMinute: 8 * 60,
  endMinute: 18 * 60,
  workDays: [1, 2, 3, 4, 5],
  holidays: [],
  utcOffsetMinutes: -180,
};

export interface SlaTargets {
  /** Minutos úteis para a primeira resposta. */
  firstResponseMinutes: number;
  /** Minutos úteis para a solução. */
  resolutionMinutes: number;
}

/** Padrão inicial (editável no admin). 1 dia útil = 600 min no expediente 08h–18h. */
export const DEFAULT_SLA: Record<Priority, SlaTargets> = {
  URGENT: { firstResponseMinutes: 60, resolutionMinutes: 240 },
  IMPORTANT: { firstResponseMinutes: 240, resolutionMinutes: 600 },
  MEDIUM: { firstResponseMinutes: 600, resolutionMinutes: 1800 },
  LOW: { firstResponseMinutes: 1200, resolutionMinutes: 3000 },
};

const MINUTE = 60_000;
const DAY_MIN = 24 * 60;

function localParts(date: Date, cal: BusinessCalendar) {
  const shifted = new Date(date.getTime() + cal.utcOffsetMinutes * MINUTE);
  return {
    shifted,
    minuteOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() + shifted.getUTCSeconds() / 60,
    weekDay: shifted.getUTCDay(),
    isoDate: shifted.toISOString().slice(0, 10),
  };
}

function isWorkDay(isoDate: string, weekDay: number, cal: BusinessCalendar): boolean {
  return cal.workDays.includes(weekDay) && !cal.holidays.includes(isoDate);
}

/** Soma minutos úteis a uma data, pulando noites, fins de semana e feriados. */
export function addBusinessMinutes(start: Date, minutes: number, cal: BusinessCalendar = DEFAULT_CALENDAR): Date {
  let remaining = Math.max(0, minutes);
  let cursor = new Date(start.getTime());

  for (let guard = 0; guard < 3660; guard++) {
    const { minuteOfDay, weekDay, isoDate } = localParts(cursor, cal);

    if (!isWorkDay(isoDate, weekDay, cal) || minuteOfDay >= cal.endMinute) {
      // pula para o início do próximo dia
      cursor = new Date(cursor.getTime() + (DAY_MIN - minuteOfDay + cal.startMinute) * MINUTE);
      continue;
    }
    if (minuteOfDay < cal.startMinute) {
      cursor = new Date(cursor.getTime() + (cal.startMinute - minuteOfDay) * MINUTE);
      continue;
    }

    const available = cal.endMinute - minuteOfDay;
    if (remaining <= available) {
      return new Date(cursor.getTime() + remaining * MINUTE);
    }
    remaining -= available;
    cursor = new Date(cursor.getTime() + available * MINUTE);
  }
  return cursor;
}

/** Minutos úteis entre duas datas (usado para tempo de atendimento em relatórios). */
export function businessMinutesBetween(from: Date, to: Date, cal: BusinessCalendar = DEFAULT_CALENDAR): number {
  if (to <= from) return 0;
  let total = 0;
  let cursor = new Date(from.getTime());

  for (let guard = 0; guard < 3660 && cursor < to; guard++) {
    const { minuteOfDay, weekDay, isoDate } = localParts(cursor, cal);
    const toNextDay = DAY_MIN - minuteOfDay + cal.startMinute;

    if (!isWorkDay(isoDate, weekDay, cal) || minuteOfDay >= cal.endMinute) {
      cursor = new Date(cursor.getTime() + toNextDay * MINUTE);
      continue;
    }
    if (minuteOfDay < cal.startMinute) {
      cursor = new Date(cursor.getTime() + (cal.startMinute - minuteOfDay) * MINUTE);
      continue;
    }
    const endOfShift = new Date(cursor.getTime() + (cal.endMinute - minuteOfDay) * MINUTE);
    const segmentEnd = endOfShift < to ? endOfShift : to;
    total += (segmentEnd.getTime() - cursor.getTime()) / MINUTE;
    cursor = segmentEnd;
  }
  return Math.round(total);
}

export type SlaState = "ok" | "at-risk" | "breached" | "met" | "none";

/**
 * Situação de um prazo: "at-risk" quando já consumiu ≥ 75% do tempo total.
 * @param doneAt quando o prazo foi cumprido (primeira resposta / solução), se já foi.
 */
export function slaState(createdAt: Date, dueAt: Date | null, doneAt: Date | null, now: Date = new Date()): SlaState {
  if (!dueAt) return "none";
  if (doneAt) return doneAt <= dueAt ? "met" : "breached";
  if (now > dueAt) return "breached";
  const total = dueAt.getTime() - createdAt.getTime();
  const used = now.getTime() - createdAt.getTime();
  return total > 0 && used / total >= 0.75 ? "at-risk" : "ok";
}
