import { describe, expect, it, vi } from "vitest";
import { MONITORS_CSV_HEADER, downloadCsv, escapeCsvValue, monitorsCsvFilename, monitorsToCsv } from "./monitors-csv";
import type { Monitor } from "./types";

function monitor(overrides: Partial<Monitor> = {}): Monitor {
  return {
    id: "9a3f6a52-0d3e-4d0f-9a11-2a5a1f0c8b21",
    workspaceId: "0b6f0f2e-6f1a-4b8a-9f2e-6c1d3a7b5e10",
    name: "API health",
    url: "https://example.com/health",
    method: "GET",
    intervalSeconds: 300,
    timeoutMs: 10_000,
    expectedStatusCodes: [200],
    headers: {},
    body: null,
    retries: 1,
    isActive: true,
    showOnStatusPage: true,
    health: "UP",
    status: "up",
    lastCheckedAt: "2026-12-07T18:30:00.000Z",
    lastStatusCode: 200,
    lastResponseTimeMs: 182,
    lastError: null,
    healthChangedAt: null,
    nextCheckAt: "2026-12-07T18:35:00.000Z",
    createdAt: "2026-11-24T00:20:00.000Z",
    updatedAt: "2026-12-07T18:30:00.000Z",
    uptime24h: 99.9,
    ...overrides,
  };
}

describe("monitorsToCsv", () => {
  it("writes the columns in the agreed order", () => {
    expect([...MONITORS_CSV_HEADER]).toEqual([
      "Name",
      "URL",
      "Method",
      "Status",
      "Interval (seconds)",
      "Uptime 24h",
      "Last response (ms)",
      "Last checked (ISO 8601)",
    ]);
    expect(monitorsToCsv([]).split("\r\n")[0]).toBe(
      "Name,URL,Method,Status,Interval (seconds),Uptime 24h,Last response (ms),Last checked (ISO 8601)",
    );
  });

  it("returns only the header row for an empty list", () => {
    expect(monitorsToCsv([])).toBe(MONITORS_CSV_HEADER.join(","));
  });

  it("writes one row per monitor with the values the page shows", () => {
    const csv = monitorsToCsv([monitor()]);
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv.split("\r\n")[1]).toBe(
      "API health,https://example.com/health,GET,up,300,99.90%,182,2026-12-07T18:30:00.000Z",
    );
  });

  it("keeps missing values as empty cells", () => {
    const csv = monitorsToCsv([monitor({ uptime24h: null, lastResponseTimeMs: null, lastCheckedAt: null })]);
    expect(csv.split("\r\n")[1]).toBe("API health,https://example.com/health,GET,up,300,,,");
  });

  it("writes a percentage with two decimals", () => {
    expect(monitorsToCsv([monitor({ uptime24h: 100 })]).split("\r\n")[1]).toContain(",100.00%,");
    expect(monitorsToCsv([monitor({ uptime24h: 98.7654 })]).split("\r\n")[1]).toContain(",98.77%,");
  });
});

describe("escapeCsvValue", () => {
  it("leaves ordinary values alone", () => {
    expect(escapeCsvValue("API health")).toBe("API health");
    expect(escapeCsvValue("https://example.com/a?b=c&d=e")).toBe("https://example.com/a?b=c&d=e");
  });

  it("quotes a value containing a comma", () => {
    expect(escapeCsvValue("API, primary")).toBe('"API, primary"');
  });

  it("quotes a value containing a quote and doubles the inner quotes", () => {
    expect(escapeCsvValue('the "main" API')).toBe('"the ""main"" API"');
  });

  it("quotes a value containing a line break", () => {
    expect(escapeCsvValue("line one\nline two")).toBe('"line one\nline two"');
    expect(escapeCsvValue("line one\r\nline two")).toBe('"line one\r\nline two"');
  });

  it("quotes and doubles when a value has both a comma and a quote", () => {
    expect(escapeCsvValue('a,"b"')).toBe('"a,""b"""');
  });

  it.each(["=1+1", "+1", "-1", "@SUM(A1)"])("prefixes the formula trigger %j with an apostrophe", (value) => {
    expect(escapeCsvValue(value)).toBe(`'${value}`);
  });

  it("prefixes a leading tab or carriage return, which Excel strips before parsing", () => {
    expect(escapeCsvValue("\t=1+1")).toBe("'\t=1+1");
    expect(escapeCsvValue("\r=1+1")).toBe("\"'\r=1+1\"");
  });

  it("escapes a formula that also needs quoting", () => {
    expect(escapeCsvValue("=HYPERLINK(1,2)")).toBe('"\'=HYPERLINK(1,2)"');
    expect(escapeCsvValue('=cmd|" /C calc"!A0')).toBe('"\'=cmd|"" /C calc""!A0"');
  });

  it("leaves single quotes alone, since CSV only treats double quotes specially", () => {
    expect(escapeCsvValue("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
  });

  it("does not touch a value where the trigger is not the first character", () => {
    expect(escapeCsvValue("a=b")).toBe("a=b");
    expect(escapeCsvValue("2+2")).toBe("2+2");
  });

  it("protects a formula-looking monitor name and URL in the row itself", () => {
    const csv = monitorsToCsv([monitor({ name: "=cmd()", url: "@evil.example" })]);
    expect(csv.split("\r\n")[1]).toBe("'=cmd(),'@evil.example,GET,up,300,99.90%,182,2026-12-07T18:30:00.000Z");
  });
});

describe("monitorsCsvFilename", () => {
  it("uses a plain name when the list is unfiltered", () => {
    expect(monitorsCsvFilename()).toBe("monitors.csv");
    expect(monitorsCsvFilename({ status: "all", q: "" })).toBe("monitors.csv");
  });

  it("states the status filter and the search", () => {
    expect(monitorsCsvFilename({ status: "down" })).toBe("monitors-down.csv");
    expect(monitorsCsvFilename({ status: "up", q: "api" })).toBe("monitors-up-search.csv");
    expect(monitorsCsvFilename({ q: "api" })).toBe("monitors-search.csv");
  });

  it("never puts the search text in the name", () => {
    expect(monitorsCsvFilename({ q: "../../etc/passwd" })).toBe("monitors-search.csv");
  });
});

describe("downloadCsv", () => {
  it("downloads the CSV as a UTF-8 file with the given name and releases the URL afterwards", async () => {
    vi.useFakeTimers();
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return "blob:mock-url";
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true, writable: true });

    const created: HTMLAnchorElement[] = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      const element = createElement(tag, options);
      if (tag === "a") created.push(element as HTMLAnchorElement);
      return element;
    }) as typeof document.createElement);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    downloadCsv("monitors-down.csv", "Name\r\nAPI health");

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(blobs[0].type).toBe("text/csv;charset=utf-8");

    // Blob.text() strips a leading BOM, so the bytes are checked directly.
    const bytes = new Uint8Array(await blobs[0].arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)).toBe("\uFEFFName\r\nAPI health");

    expect(created).toHaveLength(1);
    expect(created[0].download).toBe("monitors-down.csv");
    expect(created[0].getAttribute("href")).toBe("blob:mock-url");
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.body.contains(created[0])).toBe(false);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(30_000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");

    click.mockRestore();
    vi.useRealTimers();
  });
});
