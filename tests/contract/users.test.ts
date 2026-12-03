import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { createTest, identities } from "../helpers/convex";

describe("BASE-ID user profile contracts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("BASE-ID-01 creates one ordinary profile and keeps ensure idempotent", async () => {
    const t = createTest();
    const alice = t.withIdentity(identities.alice);

    const firstId = await alice.mutation(api.users.ensure, {});
    const secondId = await alice.mutation(api.users.ensure, {});

    expect(secondId).toEqual(firstId);
    expect(await alice.query(api.users.current, {})).toEqual({
      role: "user",
      trustedLender: false,
      displayName: "Alice Example",
    });
    expect(await t.run(async (ctx) => ctx.db.query("users").collect())).toHaveLength(1);
  });

  it("BASE-ID-02 uses the display-name fallback and updates a changed name without duplicating the profile", async () => {
    const t = createTest();
    const subject = "test-name-change";
    const initial = t.withIdentity({ subject, name: "   " });
    const userId = await initial.mutation(api.users.ensure, {});

    expect(await initial.query(api.users.current, {})).toMatchObject({ displayName: "Neighbor" });

    const renamed = t.withIdentity({ subject, name: "Renamed Neighbor" });
    expect(await renamed.mutation(api.users.ensure, {})).toEqual(userId);
    expect(await renamed.query(api.users.current, {})).toMatchObject({ displayName: "Renamed Neighbor" });
    expect(await t.run(async (ctx) => ctx.db.query("users").collect())).toHaveLength(1);
  });

  it("BASE-ID-03 derives admin only from the server allowlist", async () => {
    vi.stubEnv("ADMIN_CLERK_USER_IDS", `${identities.admin.subject}, another-admin`);
    const t = createTest();

    await t.withIdentity(identities.admin).mutation(api.users.ensure, {});
    await t.withIdentity(identities.alice).mutation(api.users.ensure, {});

    expect(await t.withIdentity(identities.admin).query(api.users.current, {})).toMatchObject({ role: "admin" });
    expect(await t.withIdentity(identities.alice).query(api.users.current, {})).toMatchObject({ role: "user" });
  });

  it("BASE-ID-05 promotes and demotes admin as the server allowlist changes", async () => {
    const t = createTest();
    const admin = t.withIdentity(identities.admin);

    vi.stubEnv("ADMIN_CLERK_USER_IDS", identities.admin.subject);
    await admin.mutation(api.users.ensure, {});
    expect(await admin.query(api.users.current, {})).toMatchObject({ role: "admin" });

    vi.stubEnv("ADMIN_CLERK_USER_IDS", "");
    await admin.mutation(api.users.ensure, {});
    expect(
      await admin.query(api.users.current, {}),
      "Admin role was not demoted after allowlist removal",
    ).toMatchObject({ role: "user" });

    vi.stubEnv("ADMIN_CLERK_USER_IDS", identities.admin.subject);
    await admin.mutation(api.users.ensure, {});
    expect(await admin.query(api.users.current, {})).toMatchObject({ role: "admin" });
  });

  it("BASE-ID-06 returns null for anonymous or missing profiles without weakening protected functions", async () => {
    const t = createTest();

    expect(await t.query(api.users.current, {})).toBeNull();
    expect(await t.withIdentity(identities.alice).query(api.users.current, {})).toBeNull();
    await expect(t.query(api.listings.listMine, {})).rejects.toThrow("Not authenticated");
  });

  it("BASE-ID-04 rejects anonymous protected listing functions", async () => {
    const t = createTest();
    await t.run(async (ctx) => ctx.db.insert("users", {
      clerkUserId: identities.alice.subject,
      role: "user",
      trustedLender: false,
      displayName: identities.alice.name,
      createdAt: 1,
    }));

    await expect(t.query(api.listings.listMine, {})).rejects.toThrow("Not authenticated");
    let createError: unknown;
    try {
      await t.mutation(api.listings.create, {
        name: "Anonymous drill",
        category: "DIY & repair",
        condition: "good",
        description: "This mutation must not succeed.",
      });
    } catch (error) {
      createError = error;
    }
    expect(createError, "Anonymous listing creation unexpectedly succeeded").toBeDefined();
    expect(createError).toMatchObject({ message: expect.stringContaining("Not authenticated") });
    expect(await t.run(async (ctx) => ctx.db.query("listings").collect())).toHaveLength(0);
  });

  it("BASE-ID-04 rejects an authenticated caller whose profile is not initialized", async () => {
    const t = createTest();

    await expect(t.withIdentity(identities.alice).query(api.listings.listMine, {}))
      .rejects.toThrow("User profile is not initialized");
  });
});
