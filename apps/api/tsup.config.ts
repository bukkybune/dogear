import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  clean: true,
  // packages/shared ships TypeScript source, which Node cannot run.
  // Bundle it into the output instead of leaving it as an import.
  noExternal: ["@dogear/shared"],
});
