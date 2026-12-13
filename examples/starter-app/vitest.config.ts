import { defineConfig } from "vitest/config";

// Only the pure helpers in src/lib and the hand-written DDL in db are unit-tested: the Vite
// config boots Nitro, which is not what a unit test needs, so this config deliberately does
// not load it.
export default defineConfig({
  test: {
    // Every test the app owns, wherever the file lives (issue #352).
    include: ["**/*.test.ts", "**/*.test.tsx"],
    environment: "node",
  },
});
