// UI tests. Reasons: docs/decisions/0007-test-tools.md
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ["src/**/*.test.{ts,tsx}", "scripts/release/**/*.test.mjs"],
      // A simulated browser: tests never open the real app window or touch the disk.
      environment: "jsdom",
      setupFiles: ["src/test/setup.ts"],
      // Each test file gets a fresh localStorage and module state.
      isolate: true,
      restoreMocks: true,
      coverage: {
        provider: "v8",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/main.tsx"],
        reporter: ["text-summary", "html"],
      },
    },
  }),
);
