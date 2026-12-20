// Release notes for the release workflow (.github/workflows/release.yml).
// Reasons: docs/decisions/0011-releases-from-tags.md
//
//   node scripts/release/notes.mjs check <tag>
//     Stops with an error if the tag is not vX.Y.Z, if a version file has another version,
//     or if CHANGELOG.md has no section for the version. In GitHub Actions it also sets the
//     step outputs "version" and "title" (the release title).
//   node scripts/release/notes.mjs write <tag> <installer> <out-file>
//     Writes the release notes: how to install, the installer's SHA-256, then the
//     version's CHANGELOG section.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

/** Stable versions only: no "-beta" or other suffix. */
const TAG = /^v(\d+\.\d+\.\d+)$/;

/** The version in a tag such as "v1.2.3", or an error. */
export function versionOfTag(tag) {
  const match = TAG.exec(tag);
  if (!match) throw new Error(`Tag "${tag}" is not vX.Y.Z. Only stable versions are released.`);
  return match[1];
}

/** The text under "## [version]" in the changelog, up to the next "## [" heading. */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start < 0) throw new Error(`CHANGELOG.md has no "## [${version}]" section.`);
  let end = lines.findIndex((line, i) => i > start && line.startsWith("## ["));
  if (end < 0) end = lines.length;
  const body = lines
    .slice(start + 1, end)
    .join("\n")
    .trim();
  if (!body) throw new Error(`The CHANGELOG.md section for ${version} is empty.`);
  return body;
}

/** "Column Explorer 1.2.0: subtitle", from the heading "## [1.2.0] - 2026-12-20: subtitle". */
export function releaseTitle(changelog, version) {
  const heading = changelog.split(/\r?\n/).find((line) => line.startsWith(`## [${version}]`)) ?? "";
  const subtitle = /^## \[[^\]]+\][^:]*:\s*(.+)$/.exec(heading)?.[1]?.trim();
  return subtitle ? `Column Explorer ${version}: ${subtitle}` : `Column Explorer ${version}`;
}

/** The versions in package.json, tauri.conf.json and Cargo.toml (the [package] one). */
export function fileVersions(read) {
  const cargo = /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(read("src-tauri/Cargo.toml"));
  return {
    "package.json": JSON.parse(read("package.json")).version,
    "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
    "src-tauri/Cargo.toml": cargo ? cargo[1] : undefined,
  };
}

/** Checks a tag before the build. Returns the version. */
export function check(tag, read) {
  const version = versionOfTag(tag);
  for (const [file, found] of Object.entries(fileVersions(read))) {
    if (found !== version) throw new Error(`${file} has version ${found}, but the tag is ${tag}.`);
  }
  changelogSection(read("CHANGELOG.md"), version);
  return version;
}

/** GitHub shows an asset with dots in place of spaces. */
export function assetName(fileName) {
  return fileName.replaceAll(" ", ".");
}

/** The release notes in Markdown. */
export function notes({ version, asset, sha256, section }) {
  return `## Install

Download \`${asset}\` below and run it. It installs over an older version and keeps your settings.

The installer isn't signed yet, so Windows SmartScreen may warn you. Select **More info**, then **Run anyway**.

SHA-256 checksum of the installer:

\`\`\`
${sha256}
\`\`\`

To check it, run this in PowerShell: \`Get-FileHash .\\${asset} -Algorithm SHA256\`

## What's new in ${version}

${section}
`;
}

const END = "END_OF_CHANGELOG_SECTION";

/**
 * Step outputs for GitHub Actions. `section` goes into `latest.json` as the update's notes,
 * which the app shows in "What's new". It has many lines, so it uses the heredoc form.
 */
export function stepOutputs({ version, title, section }) {
  if (section.split(/\r?\n/).includes(END)) throw new Error(`The changelog section contains the line ${END}.`);
  return `version=${version}\ntitle=${title}\nsection<<${END}\n${section}\n${END}\n`;
}

function main([command, tag, installer, outFile]) {
  const read = (path) => readFileSync(path, "utf8");
  if (command === "check" && tag) {
    const version = check(tag, read);
    const title = releaseTitle(read("CHANGELOG.md"), version);
    // In GitHub Actions, later steps read these as step outputs.
    if (process.env.GITHUB_OUTPUT) {
      const section = changelogSection(read("CHANGELOG.md"), version);
      appendFileSync(process.env.GITHUB_OUTPUT, stepOutputs({ version, title, section }));
    }
    console.log(`Tag ${tag} is ready: "${title}".`);
    return;
  }
  if (command === "write" && tag && installer && outFile) {
    const version = check(tag, read);
    const sha256 = createHash("sha256").update(readFileSync(installer)).digest("hex").toUpperCase();
    const asset = assetName(basename(installer));
    const section = changelogSection(read("CHANGELOG.md"), version);
    writeFileSync(outFile, notes({ version, asset, sha256, section }));
    console.log(`Wrote ${outFile}: ${asset}, SHA-256 ${sha256}.`);
    return;
  }
  throw new Error("Use: notes.mjs check <tag>  or  notes.mjs write <tag> <installer> <out-file>");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
