import { describe, expect, it } from "vitest";
import { DEFAULT_WEEKLY_WINDOWS, buildDayGrid, fitsAvailability, nextAvailableStarts, splitByLocalDay, windowsForDate } from "@/lib/availability";
import { BIT_MESRA_CALENDAR_2026_2027 } from "@/lib/bit-calendar";
import { addDays, fromLocal, localDateOf, parseHm, startOfWeek, weekdayOf } from "@/lib/time";
import { openOverrideSchema } from "@/lib/validation/booking";

const W = DEFAULT_WEEKLY_WINDOWS;
// 2026-12-07 is a Monday.
const MON = "2026-12-07";
const FRI = "2026-12-11";
const SAT = "2026-12-12";
const SUN = "2026-12-13";
const at = (d: string, hm: string) => fromLocal(d, parseHm(hm));

describe("time helpers (Asia/Kolkata)", () => {
  it("converts local wall clock to the right instant", () => {
    expect(at(MON, "05:30").toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(at(MON, "00:00").toISOString()).toBe("2026-12-06T18:30:00.000Z");
    expect(at(MON, "24:00").getTime()).toBe(at(addDays(MON, 1), "00:00").getTime());
  });
  it("derives the local date from an instant, not the UTC date", () => {
    expect(localDateOf(new Date("2026-12-06T19:00:00Z"))).toBe(MON);
    expect(weekdayOf(MON)).toBe(1);
    expect(startOfWeek(SUN)).toBe(MON);
  });
});

describe("weekday availability", () => {
  it("allows early-morning and evening sessions", () => {
    expect(fitsAvailability(at(MON, "06:00"), at(MON, "08:00"), W)).toBe(true);
    expect(fitsAvailability(at(MON, "17:30"), at(MON, "19:00"), W)).toBe(true);
  });
  it("rejects class hours and sessions that spill into them", () => {
    expect(fitsAvailability(at(MON, "10:00"), at(MON, "11:00"), W)).toBe(false);
    expect(fitsAvailability(at(MON, "07:30"), at(MON, "08:30"), W)).toBe(false);
    expect(fitsAvailability(at(MON, "17:00"), at(MON, "18:00"), W)).toBe(false);
  });
});

describe("weekend availability", () => {
  it("is open all day", () => {
    expect(fitsAvailability(at(SAT, "11:00"), at(SAT, "14:00"), W)).toBe(true);
    expect(fitsAvailability(at(SUN, "00:00"), at(SUN, "24:00"), W)).toBe(true);
  });
});

describe("midnight-crossing bookings", () => {
  it("accepts weekday night → next morning (both sides open)", () => {
    expect(fitsAvailability(at(MON, "23:00"), at(addDays(MON, 1), "01:00"), W)).toBe(true);
    expect(fitsAvailability(at(FRI, "22:30"), at(SAT, "02:00"), W)).toBe(true);
    expect(fitsAvailability(at(SUN, "23:00"), at(addDays(SUN, 1), "07:00"), W)).toBe(true);
  });
  it("rejects a crossing that runs past the morning cutoff", () => {
    expect(fitsAvailability(at(SUN, "23:00"), at(addDays(SUN, 1), "09:00"), W)).toBe(false);
  });
  it("rejects a crossing when the next day opens late", () => {
    const custom = [
      { weekday: 1, startMinute: 1050, endMinute: 1440 },
      { weekday: 2, startMinute: 60, endMinute: 480 },
    ];
    expect(fitsAvailability(at(MON, "23:00"), at(addDays(MON, 1), "02:00"), custom)).toBe(false);
  });
  it("splits intervals at local midnight", () => {
    const segs = splitByLocalDay(at(MON, "23:00"), at(addDays(MON, 1), "01:00"));
    expect(segs).toEqual([
      { date: MON, weekday: 1, startMinute: 1380, endMinute: 1440 },
      { date: addDays(MON, 1), weekday: 2, startMinute: 0, endMinute: 60 },
    ]);
  });
  it("treats adjacent windows as continuous", () => {
    const split = [
      { weekday: 6, startMinute: 0, endMinute: 600 },
      { weekday: 6, startMinute: 600, endMinute: 1440 },
    ];
    expect(fitsAvailability(at(SAT, "09:00"), at(SAT, "11:00"), split)).toBe(true);
  });
});

describe("slot grid", () => {
  it("paints unavailable, reserved and past slots", () => {
    const grid = buildDayGrid({
      date: MON,
      windows: W,
      busy: [{ start: at(MON, "18:00"), end: at(MON, "19:00"), state: "reserved" }],
      increment: 30,
      now: at(MON, "05:00"),
      minNoticeMinutes: 30,
    });
    const state = (hm: string) => grid.find((s) => s.minute === parseHm(hm))!.state;
    expect(grid).toHaveLength(48);
    expect(state("04:00")).toBe("past");
    expect(state("06:00")).toBe("available");
    expect(state("12:00")).toBe("unavailable");
    expect(state("17:30")).toBe("available");
    expect(state("18:30")).toBe("reserved");
  });
  it("suggests the next free starts, skipping busy time", () => {
    const next = nextAvailableStarts({
      from: at(MON, "17:00"),
      horizonDays: 2,
      durationMinutes: 60,
      increment: 30,
      windows: W,
      busy: [{ start: at(MON, "17:30"), end: at(MON, "18:30") }],
      limit: 2,
    });
    expect(next.map((n) => n.start.getTime())).toEqual([at(MON, "18:30").getTime(), at(MON, "19:30").getTime()]);
  });
});

describe("holiday, vacation & whole-day overrides", () => {
  it("opens full weekday hours when covered by a whole-day override", () => {
    const ov = [{ startDate: MON, endDate: MON, startMinute: 0, endMinute: 1440, title: "Holiday", kind: "holiday" }];
    expect(windowsForDate(MON, W, ov)).toEqual([[0, 1440]]);
    expect(fitsAvailability(at(MON, "10:00"), at(MON, "15:00"), W, ov)).toBe(true);
    expect(fitsAvailability(at(MON, "00:00"), at(MON, "24:00"), W, ov)).toBe(true);
    expect(fitsAvailability(at("2026-12-08", "10:00"), at("2026-12-08", "12:00"), W, ov)).toBe(false);
  });

  it("merges partial daytime overrides seamlessly into weekly windows", () => {
    const ov = [{ startDate: MON, endDate: MON, startMinute: 480, endMinute: 720, title: "Half-day break", kind: "special" }];
    expect(windowsForDate(MON, W, ov)).toEqual([
      [0, 720],
      [1050, 1440],
    ]);
    expect(fitsAvailability(at(MON, "07:00"), at(MON, "10:30"), W, ov)).toBe(true);
    expect(fitsAvailability(at(MON, "12:00"), at(MON, "14:00"), W, ov)).toBe(false);
  });

  it("unlocks class hours in buildDayGrid and nextAvailableStarts during holidays", () => {
    const ov = [{ startDate: MON, endDate: MON, startMinute: 0, endMinute: 1440, title: "Fest", kind: "event" }];
    const grid = buildDayGrid({
      date: MON,
      windows: W,
      overrides: ov,
      busy: [],
      increment: 30,
      now: at(MON, "05:00"),
      minNoticeMinutes: 30,
    });
    expect(grid.find((s) => s.minute === parseHm("12:00"))!.state).toBe("available");
    const next = nextAvailableStarts({
      from: at(MON, "10:00"),
      horizonDays: 2,
      durationMinutes: 60,
      increment: 30,
      windows: W,
      overrides: ov,
      busy: [],
      limit: 1,
    });
    expect(next[0]!.start.getTime()).toBe(at(MON, "10:00").getTime());
  });
});

describe("BIT Mesra 2026-2027 academic calendar seed", () => {
  it("contains valid entries including full Dec vacations and 3-month summer vacation", () => {
    for (const entry of BIT_MESRA_CALENDAR_2026_2027) {
      expect(openOverrideSchema.safeParse(entry).success).toBe(true);
    }
    // Full December 2026 & December 2027 winter vacations
    expect(fitsAvailability(at("2026-12-09", "11:00"), at("2026-12-09", "16:00"), W, BIT_MESRA_CALENDAR_2026_2027)).toBe(true);
    expect(fitsAvailability(at("2027-12-15", "09:00"), at("2027-12-15", "17:00"), W, BIT_MESRA_CALENDAR_2026_2027)).toBe(true);
    // 3-month summer vacation (May 7 – Aug 6, 2027) opens weekdays whole day
    expect(fitsAvailability(at("2027-06-15", "10:00"), at("2027-06-15", "17:00"), W, BIT_MESRA_CALENDAR_2026_2027)).toBe(true);
    // Republic Day 2027 (Tuesday)
    expect(fitsAvailability(at("2027-01-26", "00:00"), at("2027-01-26", "24:00"), W, BIT_MESRA_CALENDAR_2026_2027)).toBe(true);
    // Normal teaching weekday in April 2027 stays restricted during class hours
    expect(fitsAvailability(at("2027-04-07", "11:00"), at("2027-04-07", "13:00"), W, BIT_MESRA_CALENDAR_2026_2027)).toBe(false);
  });
});
