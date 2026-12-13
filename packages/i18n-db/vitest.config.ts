import { defineConfig } from "vitest/config";

// PGlite uses one embedded wasm database per test file; serial files keep the suite
// deterministic and avoid several wasm boots competing for the same CPU.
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
