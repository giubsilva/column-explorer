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

afterEach(async () => {
  cleanup();
  // Unmounted components stop listening to events one tick later. Wait for that before the
  // fake backend goes away.
  await new Promise((r) => setTimeout(r, 0));
  clearMocks();
  localStorage.clear();
});
