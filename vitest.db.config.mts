import { defineConfig } from "vitest/config";

// Real local PostgreSQL/Supabase integration suite. Requires a running local
// stack (`supabase start`); see docs/supabase-database.md. Files run serially
// because they share one mutable database.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    globalSetup: ["tests/db/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});
