import type { ShellInfo } from "../lib/types";

/** What a terminal's window title (OSC 0/2) tells us. */
export interface TermInfo {
  /** Short name for the tab: the running command or the folder. */
  label?: string;
  /** The shell's current folder, as a Windows path, when known. */
  cwd?: string;
  /** Waiting at its prompt (nothing running). Only known with shell integration. */
  idle?: boolean;
  ssh?: boolean;
}

const lastSeg = (p: string) =>
  p
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() || p;
const isWinPath = (p: string) => /^[A-Za-z]:\\/.test(p) || p.startsWith("\\\\");
const SHELL_EXE = /^(pwsh|powershell|cmd|wsl|bash|zsh|sh|conhost|openconsole)(\.exe)?$/i;

/** A Linux path inside a WSL distro, as Windows sees it. */
export function linuxToWindows(path: string, distro: string): string | undefined {
  const m = /^\/mnt\/([a-z])(\/.*)?$/i.exec(path);
  if (m) return `${m[1].toUpperCase()}:\\${(m[2] ?? "").slice(1).replace(/\//g, "\\")}`;
  if (path.startsWith("/")) return `\\\\wsl.localhost\\${distro}${path.replace(/\//g, "\\")}`.replace(/\\$/, "");
  return undefined;
}

/** A Windows path as a WSL distro sees it. */
export function windowsToLinux(path: string): string | undefined {
  const drive = /^([A-Za-z]):\\?(.*)$/.exec(path);
  if (drive) return `/mnt/${drive[1].toLowerCase()}/${drive[2].replace(/\\/g, "/")}`.replace(/\/$/, "") || "/";
  const unc = /^\\\\wsl(?:\.localhost|\$)\\[^\\]+(\\.*)?$/i.exec(path);
  if (unc) return (unc[1] ?? "\\").replace(/\\/g, "/");
  return undefined;
}

const shorten = (cmd: string) => (cmd.length > 40 ? cmd.slice(0, 39) + "…" : cmd);

/** Work out a tab name (and folder) from a title the shell or a program set. */
export function parseTitle(raw: string, shell: ShellInfo): TermInfo {
  const t = raw.trim().replace(/^Administrator:\s*/i, "");
  if (!t) return {};

  // Our own shell integration: "ce|I|<folder>" at the prompt, "ce|R|<command>" while running.
  // The folder ends with "|" (a character no Windows path can hold). Command Prompt adds
  // " - <command>" after it while a command runs, so anything after the "|" means busy.
  if (t.startsWith("ce|I|")) {
    const body = t.slice(5);
    const bar = body.indexOf("|");
    const path = bar < 0 ? body : body.slice(0, bar);
    const cwd = isWinPath(path) ? path : undefined;
    const running =
      bar < 0
        ? ""
        : body
            .slice(bar + 1)
            .replace(/^\s*-\s*/, "")
            .replace(/\s+/g, " ")
            .trim();
    if (running) return { label: shorten(running), cwd, idle: false, ssh: /^ssh\s/i.test(running) };
    return { label: lastSeg(path), cwd, idle: true };
  }
  if (t.startsWith("ce|R|")) {
    const cmd = t.slice(5);
    return { label: shorten(cmd), idle: false, ssh: /^ssh\s/i.test(cmd) };
  }

  // Bash's usual title in WSL: "user@host: ~/projects/app"
  const bash = /^[^@\s]+@[^:\s]+:\s*(.+)$/.exec(t);
  if (bash && shell.kind === "linux") {
    const path = bash[1];
    const distro = shell.id.replace(/^wsl:/, "");
    return { label: path === "~" ? "~" : lastSeg(path), cwd: linuxToWindows(path, distro) };
  }

  // Command Prompt while a command runs: "C:\WINDOWS\system32\cmd.exe - npm  run dev"
  const cmd = /^(?:.*[\\/])?(?:cmd(?:\.exe)?|Command Prompt) - (.+)$/i.exec(t);
  if (cmd) {
    const c = cmd[1].replace(/\s+/g, " ").trim();
    return { label: shorten(c), idle: false, ssh: /^ssh\s/i.test(c) };
  }

  // A bare program path (often the shell itself): keep only its name, and skip shells.
  if (/^(?:[A-Za-z]:)?[\\/].*\.exe$/i.test(t) || /^[\w.-]+\.exe$/i.test(t)) {
    const exe = lastSeg(t);
    return SHELL_EXE.test(exe) ? {} : { label: exe.replace(/\.exe$/i, "") };
  }
  if (SHELL_EXE.test(t) || /^(Windows )?PowerShell$/i.test(t)) return {};

  // Anything else a program set (vim, ssh, htop...).
  return { label: shorten(t), ssh: /^ssh\s|\bssh\b/i.test(t) };
}

/** The command that moves a shell to `path`, or undefined if that shell can't go there. */
export function cdCommand(shell: ShellInfo, path: string): string | undefined {
  // A leading space keeps it out of the tab name (and out of bash history).
  if (shell.kind === "powershell") return ` Set-Location -LiteralPath '${path.replace(/'/g, "''")}'\r`;
  if (shell.kind === "cmd") return path.startsWith("\\\\") ? undefined : ` cd /d "${path}"\r`;
  const lin = windowsToLinux(path);
  return lin ? ` cd '${lin.replace(/'/g, "'\\''")}'\r` : undefined;
}
