import { describe, expect, it } from "vitest";
import { PeriodError, isLocalDate, parsePeriodFilter, resolvePeriod, weeksIn } from "@/lib/periods";

const CAL = {
  semesterName: "Odd Semester 2026",
  semesterStart: "2026-07-15",
  semesterEnd: "2026-12-15",
  academicYear: "2026-27",
  academicYearStart: "2026-07-15",
};
const iso = (d: Date) => d.toISOString();

describe("resolvePeriod", () => {
  it("week runs Monday 00:00 IST → next Monday 00:00 IST", () => {
    // Wed 2 Dec 2026, 15:00 IST
    const p = resolvePeriod({ kind: "week" }, CAL, new Date("2026-12-02T09:30:00Z"));
    expect(iso(p.from)).toBe("2026-11-29T18:30:00.000Z"); // Mon 30 Nov 00:00 IST
    expect(iso(p.to)).toBe("2026-12-06T18:30:00.000Z"); // Mon 7 Dec 00:00 IST
  });

  it("uses the IST day, not the UTC day (Sunday night UTC is already Monday in India)", () => {
    // Sun 6 Dec 2026 19:00 UTC == Mon 7 Dec 00:30 IST → belongs to the NEW week.
    const monday = resolvePeriod({ kind: "week" }, CAL, new Date("2026-12-06T19:00:00Z"));
    expect(iso(monday.from)).toBe("2026-12-06T18:30:00.000Z");
    // Sun 6 Dec 2026 18:00 UTC == Sun 23:30 IST → still the old week.
    const sunday = resolvePeriod({ kind: "week" }, CAL, new Date("2026-12-06T18:00:00Z"));
    expect(iso(sunday.from)).toBe("2026-11-29T18:30:00.000Z");
    expect(iso(sunday.to)).toBe("2026-12-06T18:30:00.000Z");
  });

  it("month covers the IST calendar month, including the December → January rollover", () => {
    const dec = resolvePeriod({ kind: "month" }, CAL, new Date("2026-12-02T09:30:00Z"));
    expect(iso(dec.from)).toBe("2026-11-30T18:30:00.000Z");
    expect(iso(dec.to)).toBe("2026-12-31T18:30:00.000Z");
    // 31 Dec 20:00 UTC is already 1 Jan in India.
    const jan = resolvePeriod({ kind: "month" }, CAL, new Date("2026-12-31T20:00:00Z"));
    expect(iso(jan.from)).toBe("2026-12-31T18:30:00.000Z");
    expect(iso(jan.to)).toBe("2027-01-31T18:30:00.000Z");
  });

  it("semester includes its last day", () => {
    const p = resolvePeriod({ kind: "semester" }, CAL, new Date("2026-12-02T09:30:00Z"));
    expect(iso(p.from)).toBe("2026-07-14T18:30:00.000Z");
    expect(iso(p.to)).toBe("2026-12-15T18:30:00.000Z"); // 16 Dec 00:00 IST, exclusive
    expect(p.label).toBe("Odd Semester 2026");
  });

  it("rejects an inverted or malformed semester", () => {
    expect(() => resolvePeriod({ kind: "semester" }, { ...CAL, semesterEnd: "2026-01-01" })).toThrow(PeriodError);
    expect(() => resolvePeriod({ kind: "semester" }, { ...CAL, semesterStart: "soon" })).toThrow(PeriodError);
  });

  it("academic year spans exactly one year", () => {
    const p = resolvePeriod({ kind: "year" }, CAL, new Date("2026-12-02T09:30:00Z"));
    expect(iso(p.from)).toBe("2026-07-14T18:30:00.000Z");
    expect(iso(p.to)).toBe("2027-07-14T18:30:00.000Z");
    expect(p.label).toBe("Academic year 2026-27");
    const leap = resolvePeriod({ kind: "year" }, { ...CAL, academicYearStart: "2028-02-29" });
    expect(iso(leap.to)).toBe("2029-02-28T18:30:00.000Z"); // 1 Mar 2029 IST
  });

  it("all time ends at now", () => {
    const now = new Date("2026-12-02T09:30:00Z");
    const p = resolvePeriod({ kind: "all" }, CAL, now);
    expect(p.from.getTime()).toBe(0);
    expect(p.to).toBe(now);
  });

  it("custom is inclusive of both dates", () => {
    const p = resolvePeriod({ kind: "custom", from: "2026-11-01", to: "2026-11-30" }, CAL);
    expect(iso(p.from)).toBe("2026-10-31T18:30:00.000Z");
    expect(iso(p.to)).toBe("2026-11-30T18:30:00.000Z");
    const day = resolvePeriod({ kind: "custom", from: "2026-11-05", to: "2026-11-05" }, CAL);
    expect(day.to.getTime() - day.from.getTime()).toBe(86_400_000);
  });

  it("validates custom ranges", () => {
    expect(() => resolvePeriod({ kind: "custom", from: "2026-11-30", to: "2026-11-01" }, CAL)).toThrow(PeriodError);
    expect(() => resolvePeriod({ kind: "custom", from: "2026-02-30", to: "2026-03-01" }, CAL)).toThrow(PeriodError);
    expect(() => resolvePeriod({ kind: "custom", from: "01/11/2026", to: "2026-11-02" }, CAL)).toThrow(PeriodError);
    expect(() => resolvePeriod({ kind: "custom", from: "2010-01-01", to: "2026-01-01" }, CAL)).toThrow(PeriodError);
  });
});

describe("helpers", () => {
  it("isLocalDate rejects impossible dates", () => {
    expect(isLocalDate("2028-02-29")).toBe(true);
    expect(isLocalDate("2026-02-29")).toBe(false);
    expect(isLocalDate("2026-13-01")).toBe(false);
    expect(isLocalDate(20261201)).toBe(false);
  });
  it("parsePeriodFilter never trusts query input", () => {
    expect(parsePeriodFilter({ period: "semester" })).toEqual({ kind: "semester" });
    expect(parsePeriodFilter({ period: "'; DROP TABLE" })).toEqual({ kind: "month" });
    expect(parsePeriodFilter({ period: "custom", from: "2026-11-01", to: "2026-11-09" })).toEqual({
      kind: "custom",
      from: "2026-11-01",
      to: "2026-11-09",
    });
    expect(parsePeriodFilter({ period: "custom", from: "2026-11-09", to: "2026-11-01" }, "week")).toEqual({ kind: "week" });
    expect(parsePeriodFilter({})).toEqual({ kind: "month" });
  });
  it("weeksIn rounds up and never returns 0", () => {
    expect(weeksIn(new Date(0), new Date(0))).toBe(1);
    expect(weeksIn(new Date(0), new Date(8 * 86_400_000))).toBe(2);
  });
});
