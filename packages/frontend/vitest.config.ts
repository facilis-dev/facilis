import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    environment: "node",
    // The Tailwind emission test builds this package's dist/ first: @source points there.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
