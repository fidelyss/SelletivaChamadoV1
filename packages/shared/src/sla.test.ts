import { describe, expect, it } from "vitest";
import { addBusinessMinutes, businessMinutesBetween, DEFAULT_CALENDAR, slaState } from "./sla";

// Datas em horário de Brasília (-03:00)
const d = (iso: string) => new Date(iso);

describe("addBusinessMinutes (08h–18h, seg–sex, UTC-3)", () => {
  it("dentro do expediente", () => {
    expect(addBusinessMinutes(d("2026-11-26T10:00:00-03:00"), 60).toISOString()).toBe(
      d("2026-11-26T11:00:00-03:00").toISOString(),
    );
  });

  it("vira para o dia seguinte ao passar das 18h", () => {
    expect(addBusinessMinutes(d("2026-11-26T17:30:00-03:00"), 60).toISOString()).toBe(
      d("2026-11-27T08:30:00-03:00").toISOString(),
    );
  });

  it("aberto de madrugada começa a contar às 08h", () => {
    expect(addBusinessMinutes(d("2026-11-26T03:00:00-03:00"), 30).toISOString()).toBe(
      d("2026-11-26T08:30:00-03:00").toISOString(),
    );
  });

  it("pula fim de semana (sexta 17h + 2h = segunda 09h)", () => {
    expect(addBusinessMinutes(d("2026-11-27T17:00:00-03:00"), 120).toISOString()).toBe(
      d("2026-11-30T09:00:00-03:00").toISOString(),
    );
  });

  it("pula feriados", () => {
    const cal = { ...DEFAULT_CALENDAR, holidays: ["2026-12-25"] };
    expect(addBusinessMinutes(d("2026-12-24T17:00:00-03:00"), 120, cal).toISOString()).toBe(
      d("2026-12-28T09:00:00-03:00").toISOString(),
    );
  });

  it("aberto no sábado começa segunda 08h", () => {
    expect(addBusinessMinutes(d("2026-11-28T10:00:00-03:00"), 60).toISOString()).toBe(
      d("2026-11-30T09:00:00-03:00").toISOString(),
    );
  });
});

describe("businessMinutesBetween", () => {
  it("conta só o expediente", () => {
    expect(businessMinutesBetween(d("2026-11-26T17:00:00-03:00"), d("2026-11-27T09:00:00-03:00"))).toBe(120);
    expect(businessMinutesBetween(d("2026-11-27T17:00:00-03:00"), d("2026-11-30T09:00:00-03:00"))).toBe(120);
    expect(businessMinutesBetween(d("2026-11-27T09:00:00-03:00"), d("2026-11-27T09:00:00-03:00"))).toBe(0);
  });
});

describe("slaState", () => {
  const created = d("2026-11-26T08:00:00-03:00");
  const due = d("2026-11-26T12:00:00-03:00");
  it("ok / em risco / estourado / cumprido", () => {
    expect(slaState(created, due, null, d("2026-11-26T09:00:00-03:00"))).toBe("ok");
    expect(slaState(created, due, null, d("2026-11-26T11:30:00-03:00"))).toBe("at-risk");
    expect(slaState(created, due, null, d("2026-11-26T12:01:00-03:00"))).toBe("breached");
    expect(slaState(created, due, d("2026-11-26T11:00:00-03:00"))).toBe("met");
    expect(slaState(created, null, null)).toBe("none");
  });
});
