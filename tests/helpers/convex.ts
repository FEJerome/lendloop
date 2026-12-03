/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.*s");

export function createTest() {
  return convexTest({ schema, modules });
}

export const identities = {
  alice: { subject: "test-alice", name: "Alice Example" },
  bob: { subject: "test-bob", name: "Bob Example" },
  admin: { subject: "test-admin", name: "Admin Example" },
} as const;

export const validListing = {
  name: "Cordless drill",
  category: "DIY & repair",
  condition: "good",
  description: "A tested drill with two batteries.",
} as const;
