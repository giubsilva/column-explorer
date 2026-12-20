import { describe, expect, it } from "vitest";
import { assetName, changelogSection, check, notes, releaseTitle, stepOutputs, versionOfTag } from "./notes.mjs";

const CHANGELOG = `# Changelog

## [Unreleased]

## [1.2.0] - 2026-12-20: new things

### Added
- A new thing. (#9)

## [1.1.0] - 2026-12-01: older things

### Fixed
- An old fix.
`;

/** Made-up project files with one version for all, and the changelog above. */
function files(version = "1.2.0", cargoVersion = version) {
  const all = {
    "package.json": JSON.stringify({ name: "column-explorer", version }),
    "src-tauri/tauri.conf.json": JSON.stringify({ productName: "Column Explorer", version }),
    "src-tauri/Cargo.toml": `[package]\nname = "column-explorer"\nversion = "${cargoVersion}"\n\n[dependencies]\nzip = { version = "9" }\n`,
    "CHANGELOG.md": CHANGELOG,
  };
  return (path) => all[path];
}

describe("release notes", () => {
  it("accepts only stable vX.Y.Z tags", () => {
    expect(versionOfTag("v1.2.0")).toBe("1.2.0");
    expect(() => versionOfTag("v1.2.0-beta.1")).toThrow(/not vX.Y.Z/);
    expect(() => versionOfTag("1.2.0")).toThrow(/not vX.Y.Z/);
    expect(() => versionOfTag("v1.2")).toThrow(/not vX.Y.Z/);
  });

  it("takes one version's changelog section, without the next one", () => {
    const section = changelogSection(CHANGELOG, "1.2.0");
    expect(section).toBe("### Added\n- A new thing. (#9)");
    expect(changelogSection(CHANGELOG, "1.1.0")).toBe("### Fixed\n- An old fix.");
    expect(() => changelogSection(CHANGELOG, "1.3.0")).toThrow(/no "## \[1.3.0\]" section/);
    expect(() => changelogSection(CHANGELOG, "Unreleased")).toThrow(/empty/);
  });

  it("makes the release title from the changelog heading", () => {
    expect(releaseTitle(CHANGELOG, "1.2.0")).toBe("Column Explorer 1.2.0: new things");
    expect(releaseTitle("## [1.0.0] - 2026-11-01\n- A fix.", "1.0.0")).toBe("Column Explorer 1.0.0");
  });

  it("reads changelogs with Windows line ends", () => {
    expect(changelogSection(CHANGELOG.replaceAll("\n", "\r\n"), "1.1.0")).toBe("### Fixed\n- An old fix.");
  });

  it("checks that every version file matches the tag", () => {
    expect(check("v1.2.0", files())).toBe("1.2.0");
    expect(() => check("v1.2.0", files("1.1.0"))).toThrow(/package.json has version 1.1.0/);
    // A dependency's version must not count as the app's version.
    expect(() => check("v1.2.0", files("1.2.0", "1.1.0"))).toThrow(/Cargo.toml has version 1.1.0/);
    expect(() => check("v1.3.0", files("1.3.0"))).toThrow(/no "## \[1.3.0\]" section/);
  });

  it("names the asset as GitHub shows it and puts the checksum in the notes", () => {
    const asset = assetName("Column Explorer_1.2.0_x64-setup.exe");
    expect(asset).toBe("Column.Explorer_1.2.0_x64-setup.exe");
    const text = notes({ version: "1.2.0", asset, sha256: "ABC123", section: "### Added\n- A new thing." });
    expect(text).toContain("Download `Column.Explorer_1.2.0_x64-setup.exe` below");
    expect(text).toContain("```\nABC123\n```");
    expect(text).toContain("Get-FileHash .\\Column.Explorer_1.2.0_x64-setup.exe");
    expect(text).toContain("## What's new in 1.2.0\n\n### Added\n- A new thing.");
  });

  it("gives the changelog section as a many-line step output for latest.json", () => {
    const out = stepOutputs({ version: "1.2.0", title: "Column Explorer 1.2.0", section: "### Added\n- A new thing." });
    expect(out).toBe(
      "version=1.2.0\ntitle=Column Explorer 1.2.0\nsection<<END_OF_CHANGELOG_SECTION\n### Added\n- A new thing.\nEND_OF_CHANGELOG_SECTION\n",
    );
    expect(() => stepOutputs({ version: "1.2.0", title: "x", section: "a\nEND_OF_CHANGELOG_SECTION\nb" })).toThrow();
  });
});
