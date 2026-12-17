// Records the README demo GIF: the real app with made-up files (demo.html), in a hidden Edge
// window, driven by a script. Run: `npm run demo:record`. Writes docs/media/demo.gif.
// Nothing here touches real files or settings: the app talks to demoBackend.ts only.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import pngjs from "pngjs";
import gifenc from "gifenc";

const { PNG } = pngjs;
const { GIFEncoder, applyPalette, quantize } = gifenc;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(root, "docs", "media", "demo.gif");
const W = 1120;
const H = 680;
const PORT = 1431; // not 1420, so a running `tauri dev` keeps working
const DEBUG_PORT = 9335;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- browser

const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  server: { port: PORT, strictPort: true },
  logLevel: "error",
});
await server.listen();

const profile = mkdtempSync(path.join(tmpdir(), "ce-demo-edge-"));
const edge = spawn(EDGE, [
  "--headless=new",
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`,
  "--hide-scrollbars",
  "--mute-audio",
  "--no-first-run",
  "about:blank",
]);

let pageWs;
for (let i = 0; i < 50 && !pageWs; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    pageWs = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
  } catch {
    /* Edge is still starting */
  }
}
if (!pageWs) throw new Error("Edge did not start");

const ws = new WebSocket(pageWs);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let nextId = 1;
const waiting = new Map();
ws.addEventListener("message", (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) {
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});
const cdp = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const js = async (expression) => (await cdp("Runtime.evaluate", { expression, returnByValue: true })).result.value;

await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
await cdp("Page.navigate", { url: `http://localhost:${PORT}/scripts/demo/demo.html` });
for (let i = 0; i < 100 && !(await js(`!!document.querySelector('.row[title="Documents"]')`)); i++) await sleep(100);
await sleep(800);

// ---------------------------------------------------------------- input

let mouse = { x: W / 2, y: H / 2 };
const MODS = { alt: 1, ctrl: 2, shift: 8 };

/** The centre of the last visible element with this tooltip (rows and sidebar items have one). */
async function find(title, selector = "[title]") {
  const rect = await js(`(() => {
    const all = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .filter((e) => e.getAttribute("title") === ${JSON.stringify(title)} && e.offsetParent);
    const r = all.at(-1)?.getBoundingClientRect();
    return r ? { x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2 } : null;
  })()`);
  if (!rect) throw new Error(`not on screen: ${title}`);
  return rect;
}

async function moveTo({ x, y }) {
  const from = mouse;
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t * t * (3 - 2 * t); // ease in and out
    mouse = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: mouse.x, y: mouse.y });
    await sleep(22);
  }
}

async function click(target, button = "left") {
  await moveTo(target);
  await sleep(120);
  for (const type of ["mousePressed", "mouseReleased"])
    await cdp("Input.dispatchMouseEvent", { type, x: mouse.x, y: mouse.y, button, clickCount: 1 });
}

const clickTitle = async (title, selector) => click(await find(title, selector));

/** Click the visible button that shows exactly this text. */
async function clickText(text) {
  const rect = await js(`(() => {
    const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim() === ${JSON.stringify(text)} && e.offsetParent);
    const r = b?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  })()`);
  if (!rect) throw new Error(`no button: ${text}`);
  await click(rect);
}

async function key(k, { code, text, mods = [] } = {}) {
  const modifiers = mods.reduce((a, m) => a | MODS[m], 0);
  const codeOf = code ?? (k.length === 1 ? (/\d/.test(k) ? `Digit${k}` : `Key${k.toUpperCase()}`) : k);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: codeOf, text, modifiers });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: codeOf, modifiers });
}

async function type(text) {
  for (const ch of text) {
    await key(ch, { text: ch });
    await sleep(110);
  }
}

// ---------------------------------------------------------------- frames

const frames = [];
let recording = true;
const capture = (async () => {
  while (recording) {
    const t = Date.now();
    const { data } = await cdp("Page.captureScreenshot", { format: "png" });
    frames.push({ t, png: Buffer.from(data, "base64") });
    await sleep(Math.max(0, 90 - (Date.now() - t)));
  }
})();

// ---------------------------------------------------------------- the tour

const HOME = "C:\\Users\\Sam";
await sleep(1200);
await clickTitle("Documents", ".row");
await sleep(500);
await clickTitle("Projects", ".row");
await sleep(400);
await clickTitle("Harbour View Tower", ".row");
await sleep(600);
await clickTitle("Meeting notes.md", ".row");
await sleep(1800);
await clickTitle("Site photos", ".row");
await sleep(400);
await clickTitle("Roof deck.jpg", ".row");
await sleep(1500);
await key("ArrowDown");
await sleep(900);
await key("ArrowDown");
await sleep(1300);

// Type to filter a folder: go into the projects with →, then type.
await clickTitle(`${HOME}\\Documents`);
await sleep(600);
await clickTitle("Projects", ".row");
await sleep(500);
await key("ArrowRight");
await sleep(500);
await type("park");
await sleep(1600);
await key("Escape");
await sleep(500);

// Search every drive.
await key("F", { mods: ["ctrl", "shift"] });
await sleep(700);
await clickText("Everywhere");
await sleep(400);
await type("budget");
await sleep(2200);
await key("Escape");
await sleep(600);

// Photos, the gallery and the details view.
await clickTitle(`${HOME}\\Pictures`);
await sleep(700);
await clickTitle("Lake.jpg", ".row");
await sleep(1200);
await key("g", { mods: ["ctrl"] });
await sleep(2200);
await key("g", { mods: ["ctrl"] });
await sleep(500);
await key("@", { code: "Digit2", mods: ["ctrl", "shift"] });
await sleep(2000);
await key("!", { code: "Digit1", mods: ["ctrl", "shift"] });
await sleep(700);

// Right-click menu, split screen and the light theme.
await click(await find("Sunset.jpg", ".row"), "right");
await sleep(1900);
await key("Escape");
await sleep(400);
await key("\\", { code: "Backslash", mods: ["ctrl"] });
await sleep(1800);
await key("L", { mods: ["ctrl", "shift"] });
await sleep(2200);

recording = false;
await capture;
ws.close();
edge.kill();
await server.close();
setTimeout(() => rmSync(profile, { recursive: true, force: true }), 1500);

// ---------------------------------------------------------------- GIF

// To check the tour without a GIF viewer: DEMO_FRAMES=<folder> saves every 25th screenshot.
if (process.env.DEMO_FRAMES) {
  mkdirSync(process.env.DEMO_FRAMES, { recursive: true });
  const every = Number(process.env.DEMO_EVERY ?? 25);
  frames.forEach((f, i) => i % every === 0 && writeFileSync(path.join(process.env.DEMO_FRAMES, `${i}.png`), f.png));
}

// One palette for the whole GIF, from a sample of frames. Index 255 is kept for "unchanged".
const decoded = frames.map((f) => ({ t: f.t, rgba: PNG.sync.read(f.png).data }));
const sample = decoded.filter((_, i) => i % Math.max(1, Math.floor(decoded.length / 24)) === 0);
const joined = new Uint8Array(sample.reduce((n, f) => n + f.rgba.length, 0));
sample.reduce((at, f) => (joined.set(f.rgba, at), at + f.rgba.length), 0);
const palette = quantize(joined, 255);
while (palette.length < 255) palette.push([0, 0, 0]);
palette.push([255, 0, 255]); // 255: transparent, never drawn

const gif = GIFEncoder();
let shown = null;
let pending = null;
let written = 0;
const flush = (delay) => {
  if (!pending) return;
  gif.writeFrame(pending.index, W, H, {
    palette: written === 0 ? palette : undefined,
    delay,
    transparent: written > 0,
    transparentIndex: 255,
    dispose: 1,
  });
  written++;
  pending = null;
};
for (let i = 0; i < decoded.length; i++) {
  const index = applyPalette(decoded[i].rgba, palette);
  let changed = shown === null;
  if (shown) {
    for (let p = 0; p < index.length; p++) {
      if (index[p] === shown[p]) index[p] = 255;
      else changed = true;
    }
  }
  if (!changed) continue;
  flush(decoded[i].t - pending?.t);
  if (shown) {
    for (let p = 0; p < index.length; p++) if (index[p] !== 255) shown[p] = index[p];
  } else shown = Uint8Array.from(index);
  pending = { index, t: decoded[i].t };
}
flush(1500);
gif.finish();
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, gif.bytes());
const seconds = (decoded.at(-1).t - decoded[0].t) / 1000;
console.log(
  `${frames.length} screenshots, ${written} GIF frames, ${seconds.toFixed(1)} s, ${(gif.bytes().length / 1024 / 1024).toFixed(2)} MB`,
);
console.log(OUT);
process.exit(0);
