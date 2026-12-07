import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The demo is embedded via iframe from a blog page, so all asset URLs
// must stay relative (base "./") for the dist/ output to be portable.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    outDir: "dist",
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
