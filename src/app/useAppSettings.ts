// Saved settings (theme, sizes, hidden files, pins, profiles, start-up) and the sidebar lists,
// kept in localStorage between runs. Split out of App.tsx (step 5).
import { useEffect, useLayoutEffect, useState, type Dispatch, type SetStateAction } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Place, ShellInfo, SidebarSources, TermProfile } from "../lib/types";
import { api, errorText } from "../lib/api";
import { stored } from "../lib/storage";
import { applySizes, DEFAULT_ICON, DEFAULT_TEXT } from "../lib/sizes";

export type Theme = "light" | "dark";

const systemTheme: Theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

export interface AppSettingsOptions {
  /** Bumped after changes made in the app: the sidebar reads the drives again. */
  refreshKey: number;
  setToast: Dispatch<SetStateAction<string | null>>;
}

export function useAppSettings(o: AppSettingsOptions) {
  const { refreshKey, setToast } = o;

  const [places, setPlaces] = useState<Place[]>(() => stored("cache.places", []));
  const [sources, setSources] = useState<SidebarSources>(() =>
    stored("cache.sources", { cloud: [], drives: [], linux: [] }),
  );
  const [shells, setShells] = useState<ShellInfo[]>(() => stored("cache.shells", []));
  const [pinned, setPinned] = useState<string[]>(() => stored("pinned", []));
  const [theme, setTheme] = useState<Theme>(() => stored("theme", systemTheme));
  const [showHidden, setShowHidden] = useState<boolean>(() => stored("showHidden", false));
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => stored("sidebarWidth", 250));
  const [textSize, setTextSize] = useState<number>(() => stored("textSize", DEFAULT_TEXT));
  const [iconSize, setIconSize] = useState<number>(() => stored("iconSize", DEFAULT_ICON));

  const [profiles, setProfiles] = useState<TermProfile[]>(() => stored("profiles", []));
  const [integrate, setIntegrate] = useState<boolean>(() => stored("shellIntegration", true));
  const [restoreTabs, setRestoreTabs] = useState<boolean>(() => stored("restoreSession", true));
  /** Settings → Text files: double-click opens .txt, .md, .json and .log in an editor tab (#4). */
  const [openTextInTab, setOpenTextInTab] = useState<boolean>(() => stored("openTextInTab", false));

  /** Settings → Start-up: start hidden at sign-in, tray icon, closing hides the window. */
  const [keepReady, setKeepReady] = useState<boolean>(() => stored("keepReady", false));

  useEffect(() => localStorage.setItem("pinned", JSON.stringify(pinned)), [pinned]);
  useEffect(() => localStorage.setItem("profiles", JSON.stringify(profiles)), [profiles]);
  useEffect(() => localStorage.setItem("shellIntegration", JSON.stringify(integrate)), [integrate]);
  useEffect(() => localStorage.setItem("restoreSession", JSON.stringify(restoreTabs)), [restoreTabs]);
  useEffect(() => localStorage.setItem("openTextInTab", JSON.stringify(openTextInTab)), [openTextInTab]);
  useEffect(() => localStorage.setItem("showHidden", JSON.stringify(showHidden)), [showHidden]);
  useEffect(() => localStorage.setItem("sidebarWidth", JSON.stringify(sidebarWidth)), [sidebarWidth]);
  useLayoutEffect(() => {
    localStorage.setItem("textSize", JSON.stringify(textSize));
    localStorage.setItem("iconSize", JSON.stringify(iconSize));
    applySizes(textSize, iconSize);
  }, [textSize, iconSize]);
  useEffect(() => {
    localStorage.setItem("theme", JSON.stringify(theme));
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Drives in the sidebar: again when one is plugged in or removed, after changes made in
  // the app, and every minute (for the free space shown under each drive).
  useEffect(() => {
    const refresh = () =>
      api
        .sidebarSources()
        .then(setSources)
        .catch(() => {});
    // refresh never fails: it ignores a failed read and keeps the drives it has.
    if (refreshKey) void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    const off = listen("drives-changed", () => void refresh());
    return () => {
      clearInterval(timer);
      void off.then((f) => f());
    };
  }, [refreshKey]);

  // Apply the saved choice at every start (it also fixes the sign-in entry if the app moved).
  useEffect(() => {
    localStorage.setItem("keepReady", JSON.stringify(keepReady));
    api.setKeepReady(keepReady).catch((e) => setToast(errorText(e)));
    // setToast comes from useState in App and never changes: this runs when keepReady changes.
  }, [keepReady, setToast]);

  // Remember the lists for the next start.
  useEffect(() => localStorage.setItem("cache.places", JSON.stringify(places)), [places]);
  useEffect(() => localStorage.setItem("cache.sources", JSON.stringify(sources)), [sources]);
  useEffect(() => localStorage.setItem("cache.shells", JSON.stringify(shells)), [shells]);

  return {
    places,
    setPlaces,
    sources,
    setSources,
    shells,
    setShells,
    pinned,
    setPinned,
    theme,
    setTheme,
    showHidden,
    setShowHidden,
    sidebarWidth,
    setSidebarWidth,
    textSize,
    setTextSize,
    iconSize,
    setIconSize,
    profiles,
    setProfiles,
    integrate,
    setIntegrate,
    restoreTabs,
    setRestoreTabs,
    openTextInTab,
    setOpenTextInTab,
    keepReady,
    setKeepReady,
  };
}

/** Everything useAppSettings gives back. */
export type AppSettings = ReturnType<typeof useAppSettings>;
