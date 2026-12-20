import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed dev port and must not be hidden behind Vite's screen clearing.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  // Licence notices of the bundled packages ship with the app. Reasons: docs/decisions/0013-vite-8-licence-notices.md
  build: {
    license: { fileName: "third-party-licenses.md" },
    rolldownOptions: { output: { comments: { legal: true } } },
  },
});
