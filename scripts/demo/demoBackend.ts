// A made-up PC for the README demo: folders, files, drives and search results.
// Nothing here is real. It answers the app's Tauri commands through Tauri's own mock,
// like the screen tests do (src/test/fakeBackend.ts).
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type { Entry } from "../../src/lib/types";

const HOME = "C:\\Users\\Sam";
const KB = 1024;
const MB = 1024 * KB;

/** [path under Home, size]. A path that ends with "\" is a folder. */
const FILES: [string, number][] = [
  ["Desktop\\", 0],
  ["Documents\\Projects\\Harbour View Tower\\Budget 2026.xlsx", 84 * KB],
  ["Documents\\Projects\\Harbour View Tower\\Floor plan.pdf", 3.2 * MB],
  ["Documents\\Projects\\Harbour View Tower\\Meeting notes.md", 3 * KB],
  ["Documents\\Projects\\Harbour View Tower\\Schedule.docx", 41 * KB],
  ["Documents\\Projects\\Harbour View Tower\\Site photos\\Lobby.jpg", 2.4 * MB],
  ["Documents\\Projects\\Harbour View Tower\\Site photos\\Night lights.jpg", 3.1 * MB],
  ["Documents\\Projects\\Harbour View Tower\\Site photos\\Roof deck.jpg", 2.8 * MB],
  ["Documents\\Projects\\Harbour View Tower\\Site photos\\Street view.jpg", 2.2 * MB],
  ["Documents\\Projects\\Maple Street Depot\\Budget.xlsx", 52 * KB],
  ["Documents\\Projects\\Maple Street Depot\\Notes.md", 2 * KB],
  ["Documents\\Projects\\Riverside Park\\Plant list.csv", 6 * KB],
  ["Documents\\Projects\\Riverside Park\\Site plan.pdf", 1.9 * MB],
  ["Documents\\Recipes\\Banana bread.md", 2 * KB],
  ["Documents\\Recipes\\Lemon pasta.md", 2 * KB],
  ["Documents\\Taxes 2025\\Receipts.zip", 12 * MB],
  ["Documents\\Taxes 2025\\Return.pdf", 640 * KB],
  ["Documents\\Reading list.txt", 1 * KB],
  ["Downloads\\Holiday photos.zip", 148 * MB],
  ["Downloads\\Invoice 0042.pdf", 220 * KB],
  ["Downloads\\Planner template.xlsx", 36 * KB],
  ["Music\\", 0],
  ["Pictures\\Beach.jpg", 3.4 * MB],
  ["Pictures\\Forest.jpg", 2.9 * MB],
  ["Pictures\\Lake.jpg", 3.0 * MB],
  ["Pictures\\Mountains.jpg", 4.1 * MB],
  ["Pictures\\Sunset.jpg", 2.6 * MB],
  ["OneDrive\\Shared plans\\Office layout.pdf", 1.1 * MB],
  ["OneDrive\\Family budget.xlsx", 28 * KB],
];

const TEXT: Record<string, string> = {
  "Meeting notes.md":
    "# Site meeting, 12 March\n\n- Lobby tiles arrive on Friday\n- Roof deck: check the drainage plan\n- Next walk-through: 26 March, 9:00\n\nActions\n1. Send the updated budget to Alex\n2. Book the crane for week 14",
  "Notes.md": "# Maple Street Depot\n\nLoading bay doors: order two more.\nPaint colour: warm grey (sample B).",
  "Banana bread.md":
    "# Banana bread\n\n3 ripe bananas\n200 g flour\n100 g brown sugar\n2 eggs\n\nBake 55 minutes at 175 °C.",
  "Lemon pasta.md": "# Lemon pasta\n\nSpaghetti, lemon zest, parmesan, black pepper, olive oil.",
  "Reading list.txt": "The Pragmatic Programmer\nDesign of Everyday Things\nA Pattern Language",
  "Plant list.csv": "Name,Count\nBirch,12\nLavender,40\nOak,6",
};

/** Made-up "photos": simple drawn landscapes, one colour scheme for each name. */
const SCENES: Record<string, [string, string, string]> = {
  Beach: ["#7cc6e8", "#f4d9a6", "#2f8fbf"],
  Forest: ["#a7d3a1", "#2f6b3a", "#1f4a2a"],
  Lake: ["#9ec9ef", "#3d7fb8", "#2b5d86"],
  Mountains: ["#c9d8ee", "#7a8ca8", "#4a5a74"],
  Sunset: ["#f6a96b", "#d9576a", "#5b2a62"],
  Lobby: ["#e8e2d6", "#b9a98f", "#6f6250"],
  "Night lights": ["#1b2140", "#f2c14e", "#3a4170"],
  "Roof deck": ["#bfe0f5", "#c7a27a", "#6b8f5e"],
  "Street view": ["#d6e4f0", "#8d99a6", "#4f5b66"],
};

function picture(name: string): string {
  const [sky, mid, ground] = SCENES[name] ?? ["#ccd", "#99a", "#667"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>
<rect width="400" height="300" fill="url(#s)"/><circle cx="310" cy="70" r="28" fill="#fff6d8" opacity="0.85"/>
<path d="M0 190 L90 120 L170 175 L250 105 L400 185 L400 300 L0 300 Z" fill="${mid}"/>
<path d="M0 235 Q120 200 220 232 T400 226 L400 300 L0 300 Z" fill="${ground}"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const key = (p: string) => p.toLowerCase().replace(/[\\/]+$/, "");
const parentOf = (p: string) => p.slice(0, p.lastIndexOf("\\")) || p;
const nameOf = (p: string) => p.slice(p.lastIndexOf("\\") + 1);
const stem = (name: string) => name.replace(/\.[^.]+$/, "");

const items = new Map<string, Entry>();
function add(path: string, isDir: boolean, size: number, day: number) {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  items.set(key(path), {
    name,
    path,
    isDir,
    size: Math.round(size),
    modified: Date.UTC(2026, 1, 1) + day * 86_400_000,
    created: Date.UTC(2025, 10, 1) + day * 43_200_000,
    hidden: false,
    extension: !isDir && dot > 0 ? name.slice(dot + 1).toLowerCase() : null,
    sync: path.startsWith(`${HOME}\\OneDrive`) ? (isDir ? null : "cloud") : null,
  });
}
FILES.forEach(([rel, size], i) => {
  const isDir = rel.endsWith("\\");
  const path = `${HOME}\\${rel.replace(/\\$/, "")}`;
  for (let p = parentOf(path); p.length > HOME.length; p = parentOf(p)) {
    if (!items.has(key(p))) add(p, true, 0, i);
  }
  add(path, isDir, size, (i * 7) % 40);
});

const list = (dir: string) => [...items.values()].filter((e) => key(parentOf(e.path)) === key(dir));

let searchId = 0;
/** `kind`: "folder" searches `scope`; "drive" its drive; "all" every drive, as the Rust side does. */
function search(id: number, query: string, scope: string, kind: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const within = kind === "all" ? "" : kind === "drive" ? scope.slice(0, 2) : scope;
  const hits = [...items.values()]
    .filter((e) => key(e.path).startsWith(key(within)) && words.every((w) => e.name.toLowerCase().includes(w)))
    .map((e) => ({ path: e.path, name: e.name, isDir: e.isDir, hidden: false, cloud: e.sync === "cloud" }));
  searchId = id;
  setTimeout(() => {
    if (id !== searchId) return;
    void emit("search-hits", { id, hits });
    void emit("search-done", { id, total: hits.length, engines: ["index"], ms: 4, stopped: false, error: null });
  }, 120);
}

function handle(cmd: string, a: Record<string, unknown>): unknown {
  const path = (a.path as string) ?? "";
  switch (cmd) {
    case "list_dir":
      return list(path);
    case "quick_access":
      return ["", "Desktop", "Documents", "Downloads", "Pictures"].map((f) => ({
        label: f || "Home",
        path: f ? `${HOME}\\${f}` : HOME,
      }));
    case "sidebar_sources":
      return {
        cloud: [{ label: "OneDrive", path: `${HOME}\\OneDrive`, kind: "cloud" }],
        drives: [
          { label: "Local Disk (C:)", path: "C:\\", kind: "drive", total: 512 * 1024 * MB, free: 201 * 1024 * MB },
          { label: "Data (D:)", path: "D:\\", kind: "drive", total: 1024 * 1024 * MB, free: 740 * 1024 * MB },
        ],
        linux: [{ label: "Ubuntu", path: "\\\\wsl.localhost\\Ubuntu", kind: "linux" }],
      };
    case "file_info":
      return items.get(key(path)) ?? null;
    case "read_text_preview":
      return TEXT[nameOf(path)] ?? "";
    case "shell_thumbnail":
      // Only the made-up photos have a picture; other files show their icon, as in the app.
      if (!SCENES[stem(nameOf(path))]) throw new Error("No thumbnail");
      return picture(stem(nameOf(path)));
    case "list_shells":
      return [{ id: "powershell", label: "PowerShell", kind: "powershell" }];
    case "instant_search_status":
      return { state: "ready", installed: true, outdated: false, drives: [], message: null };
    case "search_start":
      search(a.id as number, a.query as string, (a.scope as string) || HOME, a.kind as string);
      return null;
    case "hotkey_status":
      return true;
    case "initial_path":
    case "startup_done":
    case "shown_done":
      return null;
    case "memory_use":
      return { bytes: 80 * MB, processes: 3 };
    default:
      return null;
  }
}

export function startDemoBackend() {
  mockIPC((cmd, payload) => handle(cmd, (payload ?? {}) as Record<string, unknown>), { shouldMockEvents: true });
  // Previews load files by URL: give the made-up photos their pictures.
  (
    window as unknown as { __TAURI_INTERNALS__: { convertFileSrc: (p: string) => string } }
  ).__TAURI_INTERNALS__.convertFileSrc = (p: string) => picture(stem(nameOf(p)));
}
