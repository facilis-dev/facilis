import { defineConfig } from "vitest/config";

// PGlite keeps state in a single embedded instance; running files serially keeps the
// suite deterministic and avoids several wasm boots competing for the same CPU.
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
