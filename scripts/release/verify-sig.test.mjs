import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keyIdText, parsePublicKey, verifySignature } from "./verify-sig.mjs";

// Made with `tauri signer` and a throw-away key used only for these tests. Its private key was
// never in the repository. The app's real public key is in src-tauri/tauri.conf.json.
// Paths are from the repository root, where the tests run.
const fixture = (name) => readFileSync(`scripts/release/fixtures/${name}`);
const data = fixture("signed.txt");
const sig = fixture("signed.txt.sig").toString("utf8");
const pub = fixture("test-key.pub").toString("utf8");
const appPub = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).plugins.updater.pubkey;

/** The signature with one of its minisign lines replaced. */
function withLine(index, change) {
  const lines = Buffer.from(sig, "base64").toString("utf8").split("\n");
  lines[index] = change(lines[index]);
  return Buffer.from(lines.join("\n")).toString("base64");
}

describe("update signature check", () => {
  it("accepts a file signed by tauri signer with the matching key", () => {
    expect(verifySignature(data, sig, pub)).toMatch(/^timestamp:\d+\tfile:fixture.txt$/);
  });

  it("shows key IDs as minisign does", () => {
    expect(keyIdText(parsePublicKey(pub).id)).toBe("1FD052BAF5B0008A");
    expect(keyIdText(parsePublicKey(appPub).id)).toBe("0A5DA76CDBEF2708");
  });

  it("refuses a signature from another key, as installed copies would", () => {
    expect(() => verifySignature(data, sig, appPub)).toThrow(
      /Signed with key 1FD052BAF5B0008A, but the app trusts key 0A5DA76CDBEF2708/,
    );
  });

  it("refuses a changed file", () => {
    const changed = Buffer.concat([data, Buffer.from("x")]);
    expect(() => verifySignature(changed, sig, pub)).toThrow(/does not match the file/);
    // Windows line ends are a change too.
    const crlf = Buffer.from(data.toString("utf8").replaceAll("\n", "\r\n"));
    expect(() => verifySignature(crlf, sig, pub)).toThrow(/does not match the file/);
  });

  it("refuses a changed trusted comment", () => {
    const forged = withLine(2, (line) => line.replace("fixture.txt", "other.txt"));
    expect(() => verifySignature(data, forged, pub)).toThrow(/trusted comment/);
  });

  it("refuses text that is not a signature or a key", () => {
    expect(() => verifySignature(data, "bm90IGEgc2lnbmF0dXJl", pub)).toThrow(/not in minisign format/);
    expect(() =>
      verifySignature(
        data,
        withLine(1, () => "AAAA"),
        pub,
      ),
    ).toThrow(/damaged/);
    expect(() => verifySignature(data, sig, "bm90IGEga2V5")).toThrow(/not in minisign format/);
  });
});
