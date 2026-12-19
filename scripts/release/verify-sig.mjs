// Checks an update signature (.sig) against the public key the app trusts.
// Installed copies refuse an update whose signature does not pass this same check.
// Reasons: docs/decisions/0011-releases-from-tags.md
//
//   node scripts/release/verify-sig.mjs <file> [<file.sig>] [--pubkey <key.pub>]
//     Default signature: <file>.sig. Default key: plugins.updater.pubkey in src-tauri/tauri.conf.json.
//
// Format (minisign, as made by `tauri signer`): the .sig and the key are base64 of minisign text.
// Key line: "Ed" + key ID (8 bytes) + Ed25519 key (32 bytes).
// Signature line: "ED" (prehashed: signs BLAKE2b-512 of the file) or "Ed" (signs the file) + key ID
// + signature (64 bytes). A second signature covers the signature and the trusted comment.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The base64 data lines of minisign text that came base64-encoded (as tauri writes it). */
function minisignLines(base64Text, what) {
  const text = Buffer.from(base64Text.trim(), "base64").toString("utf8");
  const lines = text.split(/\r?\n/).filter((line) => line !== "");
  if (!lines[0]?.startsWith("untrusted comment:")) throw new Error(`The ${what} is not in minisign format.`);
  return lines;
}

/** Key IDs as minisign shows them: the 8 bytes in reverse order, in hex. */
export function keyIdText(id) {
  return Buffer.from(id).reverse().toString("hex").toUpperCase();
}

/** Reads a public key as stored in tauri.conf.json or a .pub file. */
export function parsePublicKey(base64Text) {
  const raw = Buffer.from(minisignLines(base64Text, "public key")[1], "base64");
  if (raw.length !== 42 || raw.toString("latin1", 0, 2) !== "Ed")
    throw new Error("The public key is not an Ed25519 key.");
  const key = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: raw.subarray(10).toString("base64url") },
    format: "jwk",
  });
  return { id: raw.subarray(2, 10), key };
}

/** Reads a .sig file's content. */
export function parseSignature(base64Text) {
  const lines = minisignLines(base64Text, "signature");
  const raw = Buffer.from(lines[1] ?? "", "base64");
  const trusted = lines[2]?.startsWith("trusted comment: ") ? lines[2].slice("trusted comment: ".length) : null;
  const global = Buffer.from(lines[3] ?? "", "base64");
  const alg = raw.toString("latin1", 0, 2);
  if (raw.length !== 74 || (alg !== "ED" && alg !== "Ed") || trusted === null || global.length !== 64) {
    throw new Error("The signature is damaged or not in minisign format.");
  }
  return { prehashed: alg === "ED", id: raw.subarray(2, 10), signature: raw.subarray(10), trusted, global };
}

/**
 * Checks file data against a signature and a public key. Returns the trusted comment, or
 * throws an error that says what does not match.
 */
export function verifySignature(data, sigText, pubText) {
  const pub = parsePublicKey(pubText);
  const sig = parseSignature(sigText);
  if (!pub.id.equals(sig.id)) {
    throw new Error(
      `Signed with key ${keyIdText(sig.id)}, but the app trusts key ${keyIdText(pub.id)}. ` +
        "Installed copies would refuse this update.",
    );
  }
  const signed = sig.prehashed ? createHash("blake2b512").update(data).digest() : data;
  if (!verify(null, signed, pub.key, sig.signature)) {
    throw new Error(
      "The signature does not match the file. The file changed after signing, or the signature is damaged.",
    );
  }
  const comment = Buffer.concat([sig.signature, Buffer.from(sig.trusted, "utf8")]);
  if (!verify(null, comment, pub.key, sig.global)) throw new Error("The trusted comment of the signature was changed.");
  return sig.trusted;
}

function main(args) {
  const keyAt = args.indexOf("--pubkey");
  const pubText =
    keyAt >= 0
      ? readFileSync(args[keyAt + 1], "utf8")
      : JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).plugins.updater.pubkey;
  const [file, sigFile = `${file}.sig`] = keyAt >= 0 ? args.toSpliced(keyAt, 2) : args;
  if (!file) throw new Error("Use: verify-sig.mjs <file> [<file.sig>] [--pubkey <key.pub>]");
  const trusted = verifySignature(readFileSync(file), readFileSync(sigFile, "utf8"), pubText);
  console.log(`OK: signed with key ${keyIdText(parsePublicKey(pubText).id)}. ${trusted}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
