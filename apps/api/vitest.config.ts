import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Loads env and refuses to run against anything but the dev project.
    setupFiles: ["./test/setup.ts"],
    // Test files share one real database; run them one at a time so they
    // cannot interfere with each other's rows.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
