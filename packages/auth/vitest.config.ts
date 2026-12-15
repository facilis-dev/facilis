import { defineConfig } from "vitest/config";

// PGlite is a single embedded instance per file; serial files keep the suite deterministic.
export default defineConfig({
  test: {
    // Every test the package owns, wherever the file lives (issue #352).
    include: ["**/*.test.ts", "**/*.test.tsx"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
