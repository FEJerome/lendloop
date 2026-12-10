import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Unit/contract tests only. The live PostgreSQL suite lives in tests/db
    // (vitest.db.config.mts, `npm run test:db`) and the defect probes in
    // tests/db-mutation (vitest.db-mutation.config.mts, `npm run
    // test:db:mutation`); both require a running local Supabase stack and are
    // deliberately not part of `npm test`.
    include: ["tests/contract/**/*.test.ts", "tests/automation/**/*.test.ts"],
    restoreMocks: true,
    unstubEnvs: true,
  },
});
