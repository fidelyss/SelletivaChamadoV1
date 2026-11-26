import { addBusinessMinutes, DEFAULT_CALENDAR, DEFAULT_SLA, type BusinessCalendar, type Priority } from "@selletiva/shared";
import { prisma } from "../../db";

let calendarCache: { value: BusinessCalendar; at: number } | null = null;

export async function getCalendar(): Promise<BusinessCalendar> {
  if (calendarCache && Date.now() - calendarCache.at < 5 * 60_000) return calendarCache.value;
  const holidays = await prisma.holiday.findMany({ select: { date: true } });
  const value = { ...DEFAULT_CALENDAR, holidays: holidays.map((h) => h.date) };
  calendarCache = { value, at: Date.now() };
  return value;
}

export function invalidateCalendar() {
  calendarCache = null;
}

export async function getSlaTargets(priority: Priority) {
  const row = await prisma.slaPolicy.findUnique({ where: { priority } });
  return row
    ? { firstResponseMinutes: row.firstResponseMinutes, resolutionMinutes: row.resolutionMinutes }
    : DEFAULT_SLA[priority];
}

export async function computeSlaDates(from: Date, priority: Priority) {
  const [targets, cal] = await Promise.all([getSlaTargets(priority), getCalendar()]);
  return {
    firstResponseDueAt: addBusinessMinutes(from, targets.firstResponseMinutes, cal),
    resolutionDueAt: addBusinessMinutes(from, targets.resolutionMinutes, cal),
  };
}
