// The window's part in "never lose unsaved text" (#4): it tells Rust when it has unsaved changes,
// and answers when Rust asks before the window closes or the app quits (src-tauri/src/unsaved.rs).
import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { confirmCloseAllEditors, useDirtyTabs } from "./editorRegistry";

export function useCloseGuard() {
  const unsaved = useDirtyTabs().size > 0;

  useEffect(() => {
    api.setUnsaved(unsaved).catch(() => {});
  }, [unsaved]);

  useEffect(() => {
    const off = listen("close-asked", () => {
      void confirmCloseAllEditors().then((ok) => api.closeAnswered(ok).catch(() => {}));
    });
    return () => void off.then((f) => f());
  }, []);
}
