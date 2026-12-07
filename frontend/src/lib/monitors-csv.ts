import type { Monitor } from "./types";

/** Columns written to the export, in order. Units live in the header so the cells stay machine-readable. */
export const MONITORS_CSV_HEADER = [
  "Name",
  "URL",
  "Method",
  "Status",
  "Interval (seconds)",
  "Uptime 24h",
  "Last response (ms)",
  "Last checked (ISO 8601)",
] as const;

/** RFC 4180 line break; Excel and Sheets both accept it. */
const CRLF = "\r\n";

/** Characters that make a spreadsheet treat the cell as a formula. */
const FORMULA_START = /^[=+\-@]/;

/** A cell needs quoting when it holds a delimiter, a quote or a line break. */
const NEEDS_QUOTING = /[",\r\n]/;

/**
 * One CSV cell. A value holding a comma, a quote or a line break is quoted and its inner quotes are
 * doubled (RFC 4180). A value that a spreadsheet would run as a formula is prefixed with an apostrophe,
 * which Excel and Sheets read as "this is text" and do not display.
 */
export function escapeCsvValue(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTING.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function cell(value: string | number | null | undefined): string {
  return value == null ? "" : escapeCsvValue(String(value));
}

/**
 * The monitor rows the page is currently showing, as a CSV document. Missing values are empty cells
 * rather than dashes so the columns stay sortable. An empty list still yields the header row.
 */
export function monitorsToCsv(monitors: readonly Monitor[]): string {
  const rows = monitors.map((m) =>
    [
      cell(m.name),
      cell(m.url),
      cell(m.method),
      cell(m.status),
      cell(m.intervalSeconds),
      cell(m.uptime24h == null ? null : `${m.uptime24h.toFixed(2)}%`),
      cell(m.lastResponseTimeMs),
      cell(m.lastCheckedAt),
    ].join(","),
  );
  return [MONITORS_CSV_HEADER.join(","), ...rows].join(CRLF);
}

/**
 * `monitors.csv`, or a name that states the narrowing when a status filter or a search is active,
 * so two exports taken from different views do not overwrite each other.
 */
export function monitorsCsvFilename(view: { status?: string; q?: string } = {}): string {
  const parts = ["monitors"];
  if (view.status && view.status !== "all") parts.push(view.status);
  if (view.q) parts.push("search");
  return `${parts.join("-")}.csv`;
}

/**
 * Hands the CSV to the browser as a download. The text is prefixed with a UTF-8 BOM so Excel reads
 * non-ASCII monitor names correctly, and the object URL is released once the download has started.
 */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
