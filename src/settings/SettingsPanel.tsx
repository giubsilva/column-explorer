import { useEffect, useRef, useState } from "react";
import { Gauge, Plus, Settings, Trash2, X } from "lucide-react";
import { api } from "../lib/api";
import { average, perfStats } from "../lib/perf";
import type { AppInfo, ShellInfo, TabColor, TermProfile } from "../lib/types";
import { FeedbackButtons } from "../ui/FeedbackButtons";
import { SCHEMES } from "../terminal/terminalSchemes";
import { TAB_COLORS } from "../app/TabBar";
import { UpdatesSection } from "../updates/UpdatesSection";
import type { Updates } from "../updates/useUpdates";

interface Props {
  shells: ShellInfo[];
  profiles: TermProfile[];
  onProfiles: (p: TermProfile[]) => void;
  integrate: boolean;
  onIntegrate: (v: boolean) => void;
  restore: boolean;
  onRestore: (v: boolean) => void;
  openTextInTab: boolean;
  onOpenTextInTab: (v: boolean) => void;
  keepReady: boolean;
  onKeepReady: (v: boolean) => void;
  updates: Updates;
  onClose: () => void;
}

const secs = (ms: number) => (ms < 1000 ? `${(ms / 1000).toFixed(2)} s` : `${(ms / 1000).toFixed(1)} s`);

/** What "Keep ready in the background" saves, from start-up times measured on this PC. */
function StartupSavings({ on }: { on: boolean }) {
  const [stats, setStats] = useState(perfStats);
  const [mem, setMem] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setStats(perfStats());
    window.addEventListener("perf-stats", update);
    api
      .memoryUse()
      .then((m) => m.bytes && setMem(m.bytes))
      .catch(() => {});
    return () => window.removeEventListener("perf-stats", update);
  }, []);
  const cold = average(stats.cold);
  const warm = average(stats.warm);
  // Until a warm opening has been measured: a typical figure, labelled as such.
  const warmMs = warm ?? 150;
  return (
    <div className="startup-savings">
      <Gauge size={15} />
      <div>
        <div>
          Opening the app now:{" "}
          {cold != null ? (
            <b>
              about {secs(cold)} <small>(measured on this PC, last {stats.cold.length})</small>
            </b>
          ) : (
            <i>measuring… (shown after the next start)</i>
          )}
        </div>
        <div>
          Kept ready in the background:{" "}
          <b>
            about {secs(warmMs)}{" "}
            <small>
              {warm != null
                ? `(measured on this PC, last ${stats.warm.length})`
                : "(estimate until it has been measured)"}
            </small>
          </b>
        </div>
        {cold != null && cold > warmMs && (
          <div className="startup-saved">
            Saves about <b>{secs(cold - warmMs)}</b> each time you open it.
          </div>
        )}
        <div>
          Memory used while it waits:{" "}
          {mem != null ? (
            <b>
              about {Math.round(mem / 1048576)} MB <small>(the app and its web view, measured now)</small>
            </b>
          ) : (
            <i>about 100–200 MB (estimate)</i>
          )}
        </div>
        {on && <small>Closing the window now hides it. To quit, right-click the tray icon → Quit.</small>}
      </div>
    </div>
  );
}

/** The app and Windows versions, and the "Send feedback" buttons (#6). */
function AboutSection() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    // Without the versions the section still works: only the version line is missing.
    api
      .appInfo()
      .then(setInfo)
      .catch(() => {});
  }, []);
  return (
    <section>
      <h4>About and feedback</h4>
      {info && (
        <p className="settings-hint">
          Column Explorer {info.version} · {info.windows}
        </p>
      )}
      <FeedbackButtons />
      <p className="settings-hint">
        Opens GitHub in your browser. A problem report has the versions above filled in. Nothing is sent until you post
        it.
      </p>
    </section>
  );
}

const COLOR_NAMES = Object.keys(TAB_COLORS) as TabColor[];

/** Terminal profiles and the session / shell-integration switches. */
export function SettingsPanel(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);

  const update = (id: string, change: Partial<TermProfile>) =>
    p.onProfiles(p.profiles.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const add = () =>
    p.onProfiles([
      ...p.profiles,
      {
        id: `pr${Date.now().toString(36)}`,
        name: `Profile ${p.profiles.length + 1}`,
        shell: p.shells[0]?.id ?? "powershell",
        cwd: "",
        scheme: "",
      },
    ]);

  return (
    <div className="modal-backdrop" onMouseDown={p.onClose}>
      <div
        ref={box}
        tabIndex={-1}
        className="modal settings"
        role="dialog"
        aria-label="Settings"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") p.onClose();
        }}
      >
        <header className="settings-head">
          <Settings size={16} />
          <h3>Settings</h3>
          <button className="tool-btn icon" onClick={p.onClose} title="Close (Esc)">
            <X size={14} />
          </button>
        </header>

        <div className="settings-body">
          <section>
            <h4>Tabs</h4>
            <label className="settings-check">
              <input type="checkbox" checked={p.restore} onChange={(e) => p.onRestore(e.target.checked)} />
              <span>
                Reopen my tabs, split screen and tab names when the app starts
                <small>
                  Terminals restart in their last folder. Programs that were running in them aren't restarted.
                </small>
              </span>
            </label>
          </section>

          <section>
            <h4>Text files</h4>
            <label className="settings-check">
              <input type="checkbox" checked={p.openTextInTab} onChange={(e) => p.onOpenTextInTab(e.target.checked)} />
              <span>
                Open text files in a tab
                <small>
                  Double-click opens .txt, .md, .json and .log files in an editor tab. When this is off, they open in
                  their default app. You can always right-click a text file and select Edit in tab.
                </small>
              </span>
            </label>
          </section>

          <section>
            <h4>Start-up</h4>
            <label className="settings-check">
              <input type="checkbox" checked={p.keepReady} onChange={(e) => p.onKeepReady(e.target.checked)} />
              <span>
                Keep ready in the background, so it opens at once
                <small>
                  Starts hidden when you sign in to Windows, with an icon in the taskbar tray. Closing the window hides
                  it instead of quitting. Win+E, Ctrl+Alt+E and the Start menu then just show it.
                </small>
              </span>
            </label>
            <StartupSavings on={p.keepReady} />
          </section>

          <section>
            <h4>Terminal</h4>
            <label className="settings-check">
              <input type="checkbox" checked={p.integrate} onChange={(e) => p.onIntegrate(e.target.checked)} />
              <span>
                Name terminal tabs after their folder or running command
                <small>
                  Adds a small prompt hook to PowerShell and Command Prompt terminals opened in this app. It's also what
                  makes "cd here" possible. Applies to terminals opened after the change.
                </small>
              </span>
            </label>
          </section>

          <section>
            <h4>Terminal profiles</h4>
            <p className="settings-hint">
              Presets for a shell, starting folder, colours and a fixed tab name. Open them from the ▾ next to the
              new-tab button, or from Open terminal in a folder's menu.
            </p>
            {p.profiles.map((pr) => (
              <div className="profile-row" key={pr.id}>
                <label>
                  Name
                  <input value={pr.name} onChange={(e) => update(pr.id, { name: e.target.value })} spellCheck={false} />
                </label>
                <label>
                  Shell
                  <select value={pr.shell} onChange={(e) => update(pr.id, { shell: e.target.value })}>
                    {p.shells.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                    {!p.shells.some((s) => s.id === pr.shell) && (
                      <option value={pr.shell}>{pr.shell} (not found)</option>
                    )}
                  </select>
                </label>
                <label className="wide">
                  Starting folder
                  <input
                    value={pr.cwd}
                    placeholder="The folder it's opened from"
                    onChange={(e) => update(pr.id, { cwd: e.target.value })}
                    spellCheck={false}
                  />
                </label>
                <label>
                  Colour scheme
                  <select value={pr.scheme} onChange={(e) => update(pr.id, { scheme: e.target.value })}>
                    {SCHEMES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tab colour
                  <select
                    value={pr.color ?? ""}
                    onChange={(e) => update(pr.id, { color: (e.target.value || undefined) as TabColor | undefined })}
                  >
                    <option value="">None</option>
                    {COLOR_NAMES.map((c) => (
                      <option key={c} value={c}>
                        {c[0].toUpperCase() + c.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="tool-btn icon profile-delete"
                  title="Delete profile"
                  onClick={() => p.onProfiles(p.profiles.filter((x) => x.id !== pr.id))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button className="tool-btn profile-add" onClick={add} disabled={!p.shells.length}>
              <Plus size={14} />
              <span>Add profile</span>
            </button>
          </section>

          <UpdatesSection u={p.updates} />

          <AboutSection />
        </div>
      </div>
    </div>
  );
}
