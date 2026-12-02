import { describe, expect, it } from "vitest";
import { buildGraph, computeStreaks, lastMonths, levelFor, monthLabel, rangeStart } from "@/lib/contribution";
import { addDays, weekdayOf } from "@/lib/time";

const TODAY = "2026-12-02"; // Wednesday

describe("graph levels", () => {
  it("maps counts to 5 intensity levels", () => {
    expect([0, 1, 2, 3, 4, 5, 12].map(levelFor)).toEqual([0, 1, 2, 3, 3, 4, 4]);
    expect(levelFor(-3)).toBe(0);
  });
});

describe("buildGraph", () => {
  it("returns Monday-first weeks of exactly 7 cells covering the range", () => {
    const from = "2026-11-25"; // Wednesday
    const weeks = buildGraph({ days: new Map(), from, to: TODAY });
    expect(weeks).toHaveLength(2);
    for (const w of weeks) {
      expect(w).toHaveLength(7);
      expect(weekdayOf(w[0]!.date)).toBe(1);
      expect(weekdayOf(w[6]!.date)).toBe(0);
    }
    expect(weeks[0]![0]!.date).toBe("2026-11-23");
    expect(weeks[1]![6]!.date).toBe("2026-12-06");
  });

  it("marks padding cells outside the range and never counts them", () => {
    const days = new Map([
      ["2026-11-23", 9], // before `from` → padding
      ["2026-11-25", 1],
      ["2026-12-02", 3],
      ["2026-12-03", 7], // after `to` → padding
    ]);
    const cells = buildGraph({ days, from: "2026-11-25", to: TODAY }).flat();
    const cell = (d: string) => cells.find((c) => c.date === d)!;
    expect(cell("2026-11-23")).toMatchObject({ inRange: false, count: 0, level: 0 });
    expect(cell("2026-11-25")).toMatchObject({ inRange: true, count: 1, level: 1 });
    expect(cell("2026-12-02")).toMatchObject({ inRange: true, count: 3, level: 3 });
    expect(cell("2026-12-03")).toMatchObject({ inRange: false, count: 0 });
    expect(cells.filter((c) => c.inRange)).toHaveLength(8);
  });

  it("accepts plain records and handles a one-day and an inverted range", () => {
    expect(buildGraph({ days: { [TODAY]: 5 }, from: TODAY, to: TODAY }).flat().find((c) => c.inRange)).toMatchObject({
      date: TODAY,
      count: 5,
      level: 4,
    });
    expect(buildGraph({ days: {}, from: TODAY, to: addDays(TODAY, -1) })).toEqual([]);
  });

  it("covers a full year in 53–54 week columns", () => {
    const weeks = buildGraph({ days: {}, from: rangeStart("1y", TODAY), to: TODAY });
    expect(weeks.length).toBeGreaterThanOrEqual(53);
    expect(weeks.length).toBeLessThanOrEqual(54);
    expect(weeks.flat().filter((c) => c.inRange)).toHaveLength(365);
  });
});

describe("computeStreaks", () => {
  const days = (...offsets: number[]) => new Set(offsets.map((o) => addDays(TODAY, o)));

  it("is zero with no activity", () => {
    expect(computeStreaks(new Set(), TODAY)).toEqual({ current: 0, longest: 0 });
  });
  it("counts a run ending today", () => {
    expect(computeStreaks(days(0, -1, -2), TODAY)).toEqual({ current: 3, longest: 3 });
  });
  it("keeps the streak alive when the last active day was yesterday", () => {
    expect(computeStreaks(days(-1, -2), TODAY)).toEqual({ current: 2, longest: 2 });
  });
  it("breaks the current streak after a full missed day", () => {
    expect(computeStreaks(days(-2, -3, -4), TODAY)).toEqual({ current: 0, longest: 3 });
  });
  it("a gap splits runs; longest is remembered", () => {
    expect(computeStreaks(days(0, -1, -3, -4, -5, -6), TODAY)).toEqual({ current: 2, longest: 4 });
  });
  it("runs across month and year boundaries", () => {
    const set = new Set(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(computeStreaks(set, TODAY)).toEqual({ current: 4, longest: 4 });
    const newYear = new Set(["2025-12-30", "2025-12-31", "2026-01-01"]);
    expect(computeStreaks(newYear, "2026-01-01")).toEqual({ current: 3, longest: 3 });
  });
  it("accepts any iterable and ignores duplicates / future dates for the current streak", () => {
    expect(computeStreaks([TODAY, TODAY, addDays(TODAY, 3)], TODAY)).toEqual({ current: 1, longest: 1 });
  });
});

describe("ranges and months", () => {
  it("computes range starts", () => {
    expect(rangeStart("3m", TODAY)).toBe(addDays(TODAY, -90));
    expect(rangeStart("1y", TODAY)).toBe(addDays(TODAY, -364));
    expect(rangeStart("all", TODAY, "2024-08-01")).toBe("2024-08-01");
    expect(rangeStart("all", TODAY, addDays(TODAY, -5))).toBe(addDays(TODAY, -90));
    expect(rangeStart("all", TODAY, null)).toBe(addDays(TODAY, -90));
  });
  it("lists trailing months across a year boundary", () => {
    expect(lastMonths("2026-02-10", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(lastMonths(TODAY, 12)).toHaveLength(12);
    expect(monthLabel("2026-02")).toBe("Feb 2026");
  });
});
