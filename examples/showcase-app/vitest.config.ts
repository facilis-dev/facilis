import { defineConfig } from "vitest/config";

// The tests cover pure helpers and the catalogues, so they run in Node without a DOM or the
// Vite plugin chain. The dev server config is deliberately not loaded here.
export default defineConfig({
  test: {
    // Every test the app owns, wherever the file lives (issue #352).
    include: ["**/*.test.ts", "**/*.test.tsx"],
    environment: "node",
  },
});
