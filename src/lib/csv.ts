/**
 * Minimal, safe CSV writer (RFC 4180). PURE.
 *
 * Spreadsheet apps execute cells that begin with = + - @ (also tab / CR) as formulas,
 * so exporting user-entered text verbatim is an injection vector. Such cells are
 * prefixed with a single quote, which spreadsheets render as plain text.
 */
export type CsvValue = string | number | boolean | Date | null | undefined;

export type CsvColumn<T> = {
  header: string;
  /** Property name, or a function computing the cell. */
  value: keyof T | ((row: T) => CsvValue);
};

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (value instanceof Date) text = Number.isNaN(value.getTime()) ? "" : value.toISOString();
  else if (typeof value === "number") text = Number.isFinite(value) ? String(value) : "";
  else if (typeof value === "boolean") text = value ? "true" : "false";
  else text = value;
  // Numbers are data, not user text: a negative number must stay numeric.
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(",")];
  for (const row of rows) {
    lines.push(
      columns
        .map((c) => csvCell(typeof c.value === "function" ? c.value(row) : (row[c.value] as CsvValue)))
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
