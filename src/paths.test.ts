import { describe, expect, it } from "vitest";
import { ancestors, baseName, chainFrom, isApps, normalize, parentOf, pathKey, samePath, sepOf } from "./paths";

describe("normalize", () => {
  it("cleans a drive path", () => {
    expect(normalize("c:/Users//Sam/")).toBe("C:\\Users\\Sam");
    expect(normalize("  C:\\Users  ")).toBe("C:\\Users");
    expect(normalize("d:")).toBe("D:\\");
  });

  it("keeps the server and share of a network path", () => {
    expect(normalize("\\\\server\\share\\docs\\")).toBe("\\\\server\\share\\docs");
  });

  it("cleans a Unix path", () => {
    expect(normalize("/home//sam/")).toBe("/home/sam");
  });

  it("knows the Apps list", () => {
    expect(normalize("APPS:")).toBe("apps:");
    expect(isApps("Apps:")).toBe(true);
    expect(isApps(null)).toBe(false);
    expect(isApps("C:\\apps:")).toBe(false);
  });
});

describe("ancestors", () => {
  it("lists every folder from the root down", () => {
    expect(ancestors("C:\\Users\\Sam")).toEqual(["C:\\", "C:\\Users", "C:\\Users\\Sam"]);
    expect(ancestors("\\\\server\\share\\a\\b")).toEqual([
      "\\\\server\\share\\",
      "\\\\server\\share\\a",
      "\\\\server\\share\\a\\b",
    ]);
    expect(ancestors("/home/sam")).toEqual(["/", "/home", "/home/sam"]);
  });

  it("gives only the root for a drive", () => {
    expect(ancestors("C:\\")).toEqual(["C:\\"]);
  });
});

describe("samePath and pathKey", () => {
  it("ignore case, slashes and a trailing separator on Windows", () => {
    expect(samePath("C:\\Users\\SAM\\", "c:/users/sam")).toBe(true);
    expect(pathKey("C:\\Users\\Sam")).toBe("c:\\users\\sam");
  });

  it("respect case on Unix paths", () => {
    expect(samePath("/home/Sam", "/home/sam")).toBe(false);
  });

  it("tell different folders apart", () => {
    expect(samePath("C:\\Users\\Sam", "C:\\Users\\Sam2")).toBe(false);
  });
});

describe("chainFrom", () => {
  it("starts at the base folder", () => {
    expect(chainFrom("c:\\users", "C:\\Users\\Sam\\Docs")).toEqual([
      "C:\\Users",
      "C:\\Users\\Sam",
      "C:\\Users\\Sam\\Docs",
    ]);
  });

  it("gives the full chain when the base is not above the path", () => {
    expect(chainFrom("D:\\", "C:\\Users")).toEqual(["C:\\", "C:\\Users"]);
  });
});

describe("parentOf", () => {
  it("gives the folder above", () => {
    expect(parentOf("C:\\Users\\Sam")).toBe("C:\\Users");
    expect(parentOf("C:\\Users")).toBe("C:\\");
  });

  it("gives null at a root", () => {
    expect(parentOf("C:\\")).toBeNull();
    expect(parentOf("\\\\server\\share")).toBeNull();
  });
});

describe("baseName", () => {
  it("gives the last part", () => {
    expect(baseName("C:\\Users\\Sam\\notes.txt")).toBe("notes.txt");
    expect(baseName("/home/sam/")).toBe("sam");
  });

  it("gives the root itself for a root", () => {
    expect(baseName("C:\\")).toBe("C:\\");
    expect(baseName("\\\\server\\share")).toBe("\\\\server\\share\\");
  });

  it("names the Apps list", () => {
    expect(baseName("apps:")).toBe("Apps");
  });
});

describe("sepOf", () => {
  it("picks the separator of the path style", () => {
    expect(sepOf("C:\\a")).toBe("\\");
    expect(sepOf("\\\\server\\share")).toBe("\\");
    expect(sepOf("/home")).toBe("/");
  });
});
