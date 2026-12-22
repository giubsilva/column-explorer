import { describe, expect, it } from "vitest";
import { byLabel, extsOf, FILE_TYPES, OTHER, typeOf } from "./fileTypes";

describe("typeOf", () => {
  it("finds the group from the extension, in any case", () => {
    expect(typeOf("Report.PDF", false)).toEqual({ id: "pdf", label: "PDF", ext: "pdf" });
    expect(typeOf("backup.tar.gz", false)).toMatchObject({ id: "archives", ext: "gz" });
    expect(typeOf("notes.markdown", false)).toMatchObject({ id: "text", ext: "markdown" });
  });

  it("puts folders in their own group, whatever the name", () => {
    expect(typeOf("photos.2026", true)).toEqual({ id: "folders", label: "Folders", ext: null });
  });

  it("puts unknown and missing extensions in Other", () => {
    expect(typeOf("data.xyz", false)).toEqual({ ...OTHER, ext: "xyz" });
    expect(typeOf("README", false)).toEqual({ ...OTHER, ext: null });
    // A name that starts with a dot has no extension.
    expect(typeOf(".gitignore", false)).toEqual({ ...OTHER, ext: null });
  });
});

describe("FILE_TYPES", () => {
  it("gives each extension to one group only", () => {
    const seen = new Map<string, string>();
    for (const t of FILE_TYPES) {
      for (const e of t.exts) {
        expect(seen.get(e), `${e} is in ${seen.get(e)} and ${t.id}`).toBeUndefined();
        seen.set(e, t.id);
      }
    }
  });

  it("uses lower-case extensions without a dot", () => {
    for (const t of FILE_TYPES) for (const e of t.exts) expect(e).toMatch(/^[a-z0-9]+$/);
  });

  it("is in order by label", () => {
    const labels = FILE_TYPES.map((t) => t.label);
    expect(labels).toEqual([...labels].sort(byLabel));
  });
});

describe("extsOf", () => {
  it("joins the extensions of the chosen groups", () => {
    expect(extsOf(["pdf", "word"])).toEqual(["pdf", "docx", "doc", "docm", "dotx", "rtf", "odt"]);
    expect(extsOf([])).toEqual([]);
    expect(extsOf(["unknown"])).toEqual([]);
  });
});

describe("byLabel", () => {
  it("sorts by name, ignoring case, with Other last", () => {
    expect(["Other", "Word", "audio", "PDF"].sort(byLabel)).toEqual(["audio", "PDF", "Word", "Other"]);
  });
});
