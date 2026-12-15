import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Every test the package owns, wherever the file lives (issue #352).
    include: ["**/*.test.ts", "**/*.test.tsx"],
    environment: "node",
  },
});
