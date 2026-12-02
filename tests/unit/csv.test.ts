import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";

describe("csvCell", () => {
  it("leaves plain values alone", () => {
    expect(csvCell("Raat Ke Raag")).toBe("Raat Ke Raag");
    expect(csvCell(42)).toBe("42");
    expect(csvCell(true)).toBe("true");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
  });
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell("Rock, Indie")).toBe('"Rock, Indie"');
    expect(csvCell('The "Loud" Ones')).toBe('"The ""Loud"" Ones"');
    expect(csvCell("line one\nline two")).toBe('"line one\nline two"');
  });
  it("neutralises spreadsheet formulas in text", () => {
    expect(csvCell("=HYPERLINK(\"http://evil\")")).toBe("\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\t=1+1")).toBe("'\t=1+1");
  });
  it("keeps real negative numbers numeric", () => {
    expect(csvCell(-5)).toBe("-5");
  });
  it("serialises dates as ISO instants", () => {
    expect(csvCell(new Date("2026-12-02T09:30:00Z"))).toBe("2026-12-02T09:30:00.000Z");
  });
});

describe("toCsv", () => {
  it("writes a header and CRLF rows from keys and accessors", () => {
    const rows = [
      { name: "Aarav", hours: 3.5, note: "ok" },
      { name: "=cmd|' /C calc'!A0", hours: 0, note: "a,b" },
    ];
    const csv = toCsv(rows, [
      { header: "Name", value: "name" },
      { header: "Hours", value: (r) => r.hours },
      { header: "Note, extra", value: "note" },
    ]);
    expect(csv).toBe(`Name,Hours,"Note, extra"\r\nAarav,3.5,ok\r\n'=cmd|' /C calc'!A0,0,"a,b"\r\n`);
  });
  it("emits only the header for no rows", () => {
    expect(toCsv([], [{ header: "A", value: () => 1 }])).toBe("A\r\n");
  });
});
