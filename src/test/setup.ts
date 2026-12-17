// Runs before each test file (vitest.config.ts → setupFiles).
import "@testing-library/jest-dom/vitest";
import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Browser features that jsdom does not have. The app only needs them to exist.
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
vi.stubGlobal("ResizeObserver", NoopObserver);
vi.stubGlobal("IntersectionObserver", NoopObserver);
vi.stubGlobal(
  "matchMedia",
  (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList,
);
Element.prototype.scrollIntoView = () => {};

// Repeating timers started during a test stop when it ends. A module copy from an earlier
// test (see startApp) would otherwise keep running, for example the saved-tabs heartbeat.
const timers = new Set<ReturnType<typeof setInterval>>();
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
  const id = realSetInterval(...args);
  timers.add(id);
  return id;
}) as typeof setInterval;

afterEach(async () => {
  cleanup();
  timers.forEach((id) => clearInterval(id));
  timers.clear();
  // Unmounted components stop listening to events one tick later. Wait for that before the
  // fake backend goes away.
  await new Promise((r) => setTimeout(r, 0));
  clearMocks();
  localStorage.clear();
});
