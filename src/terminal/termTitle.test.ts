import { describe, expect, it } from "vitest";
import { cdCommand, linuxToWindows, parseTitle, windowsToLinux } from "./termTitle";
import type { ShellInfo } from "../lib/types";

const pwsh: ShellInfo = { id: "powershell", label: "PowerShell", kind: "powershell" };
const cmd: ShellInfo = { id: "cmd", label: "Command Prompt", kind: "cmd" };
const wsl: ShellInfo = { id: "wsl:Ubuntu", label: "Ubuntu", kind: "linux" };

describe("linuxToWindows", () => {
  it("maps /mnt/<drive> to the drive", () => {
    expect(linuxToWindows("/mnt/c/Users/sam", "Ubuntu")).toBe("C:\\Users\\sam");
    expect(linuxToWindows("/mnt/d", "Ubuntu")).toBe("D:\\");
  });

  it("maps other paths into the distro's share", () => {
    expect(linuxToWindows("/home/sam", "Ubuntu")).toBe("\\\\wsl.localhost\\Ubuntu\\home\\sam");
    expect(linuxToWindows("/", "Ubuntu")).toBe("\\\\wsl.localhost\\Ubuntu");
  });

  it("gives nothing for a relative path", () => {
    expect(linuxToWindows("~/projects", "Ubuntu")).toBeUndefined();
  });
});

describe("windowsToLinux", () => {
  it("maps a drive to /mnt/<drive>", () => {
    expect(windowsToLinux("C:\\Users\\sam")).toBe("/mnt/c/Users/sam");
    expect(windowsToLinux("C:\\")).toBe("/mnt/c");
  });

  it("maps a distro share to its own path", () => {
    expect(windowsToLinux("\\\\wsl.localhost\\Ubuntu\\home\\sam")).toBe("/home/sam");
    expect(windowsToLinux("\\\\wsl$\\Ubuntu")).toBe("/");
  });

  it("gives nothing for another network share", () => {
    expect(windowsToLinux("\\\\server\\share")).toBeUndefined();
  });
});

describe("parseTitle", () => {
  it("reads the folder from our prompt hook", () => {
    expect(parseTitle("ce|I|C:\\Users\\sam|", pwsh)).toEqual({ label: "sam", cwd: "C:\\Users\\sam", idle: true });
  });

  it("sees a running command after the prompt folder", () => {
    expect(parseTitle("ce|I|C:\\Projects| - npm  run dev", cmd)).toEqual({
      label: "npm run dev",
      cwd: "C:\\Projects",
      idle: false,
      ssh: false,
    });
  });

  it("reads a running command and spots ssh", () => {
    expect(parseTitle("ce|R|ssh sam@example", pwsh)).toEqual({ label: "ssh sam@example", idle: false, ssh: true });
  });

  it("reads bash's title in WSL", () => {
    expect(parseTitle("sam@laptop: /mnt/c/Users", wsl)).toEqual({ label: "Users", cwd: "C:\\Users" });
    expect(parseTitle("sam@laptop: ~/projects/app", wsl)).toMatchObject({ label: "app" });
    expect(parseTitle("sam@laptop: ~", wsl)).toMatchObject({ label: "~" });
  });

  it("reads Command Prompt's title while a command runs", () => {
    expect(parseTitle("C:\\WINDOWS\\system32\\cmd.exe - npm  run dev", cmd)).toEqual({
      label: "npm run dev",
      idle: false,
      ssh: false,
    });
  });

  it("ignores the shell's own name", () => {
    expect(parseTitle("C:\\Program Files\\PowerShell\\7\\pwsh.exe", pwsh)).toEqual({});
    expect(parseTitle("Administrator: Windows PowerShell", pwsh)).toEqual({});
    expect(parseTitle("cmd.exe", cmd)).toEqual({});
    expect(parseTitle("   ", pwsh)).toEqual({});
  });

  it("shows another program by name", () => {
    expect(parseTitle("C:\\Tools\\htop.exe", pwsh)).toEqual({ label: "htop" });
    expect(parseTitle("vim notes.md", wsl)).toEqual({ label: "vim notes.md", ssh: false });
  });

  it("shortens a long title to 40 characters", () => {
    const label = parseTitle("ce|R|" + "a".repeat(50), pwsh).label!;
    expect(label).toHaveLength(40);
    expect(label.endsWith("…")).toBe(true);
  });
});

describe("cdCommand", () => {
  it("quotes the path for PowerShell", () => {
    expect(cdCommand(pwsh, "C:\\Sam's files")).toBe(" Set-Location -LiteralPath 'C:\\Sam''s files'\r");
  });

  it("uses cd /d for Command Prompt, which cannot go to a network share", () => {
    expect(cdCommand(cmd, "D:\\Projects")).toBe(' cd /d "D:\\Projects"\r');
    expect(cdCommand(cmd, "\\\\server\\share")).toBeUndefined();
  });

  it("uses the Linux path in WSL", () => {
    expect(cdCommand(wsl, "C:\\Sam's")).toBe(" cd '/mnt/c/Sam'\\''s'\r");
    expect(cdCommand(wsl, "\\\\server\\share")).toBeUndefined();
  });

  it("starts with a space, which keeps it out of the tab name and history", () => {
    for (const shell of [pwsh, cmd, wsl]) expect(cdCommand(shell, "C:\\Temp")?.startsWith(" ")).toBe(true);
  });
});
