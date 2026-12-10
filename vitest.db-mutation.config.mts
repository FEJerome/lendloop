import { defineConfig } from "vitest/config";

// Defect-probe (mutation-red) suite. Deliberately breaks RLS policies, RPC
// checks and constraints one at a time, proves the security assertions catch
// each defect, then restores the original definition and proves the assertion
// passes again. Never part of `npm test` / `npm run test:db`.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/db-mutation/**/*.test.ts"],
    globalSetup: ["tests/db/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
