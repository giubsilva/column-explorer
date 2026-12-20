import { describe, expect, it } from "vitest";
import { checkDue, checkedText, DAY, justUpdated, notesLines } from "./updatePolicy";

describe("checkDue", () => {
  const now = Date.UTC(2026, 11, 19, 12);

  it("checks the first time and then at most once a day", () => {
    expect(checkDue(true, null, now)).toBe(true);
    expect(checkDue(true, now - DAY + 1000, now)).toBe(false);
    expect(checkDue(true, now - DAY, now)).toBe(true);
  });

  it("never checks when checks are off", () => {
    expect(checkDue(false, null, now)).toBe(false);
    expect(checkDue(false, now - 30 * DAY, now)).toBe(false);
  });

  it("checks when the clock moved back", () => {
    expect(checkDue(true, now + DAY, now)).toBe(true);
  });
});

describe("justUpdated", () => {
  it("is true only when a saved version differs", () => {
    expect(justUpdated("0.5.0", "0.6.0")).toBe(true);
    expect(justUpdated("0.6.0", "0.6.0")).toBe(false);
    expect(justUpdated(null, "0.6.0")).toBe(false);
  });
});

describe("checkedText", () => {
  const now = new Date(2026, 11, 19, 15, 0).getTime();

  it("says never, today with the time, or the date", () => {
    expect(checkedText(null, now)).toBe("never");
    expect(checkedText(new Date(2026, 11, 19, 10, 42).getTime(), now)).toMatch(/^today at .*42/);
    expect(checkedText(new Date(2026, 11, 17, 10, 42).getTime(), now)).toBe(
      new Date(2026, 11, 17).toLocaleDateString(),
    );
  });
});

describe("notesLines", () => {
  it("keeps headings and list items, and drops Markdown marks", () => {
    expect(notesLines("### Added\r\n- **Update notices** in `Settings`.\n\nPlain text.\n* Other item")).toEqual([
      { kind: "heading", text: "Added" },
      { kind: "item", text: "Update notices in Settings." },
      { kind: "text", text: "Plain text." },
      { kind: "item", text: "Other item" },
    ]);
  });

  it("keeps HTML as plain text", () => {
    expect(notesLines("<img src=x onerror=alert(1)>")).toEqual([
      { kind: "text", text: "<img src=x onerror=alert(1)>" },
    ]);
  });
});
